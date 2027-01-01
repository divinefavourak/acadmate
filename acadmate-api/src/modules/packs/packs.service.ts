import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PackKind } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { UploadService } from '../upload/upload.service';
import { PACK_FORMAT, PackContents, PackQuestion, sealPack, sha256 } from './pack-file';
import { loadPackImage, PackImage } from './pack-images';

const ENGLISH_CODE = 'ENG'; // its pack also carries the novels
const KEEP_VERSIONS = 2; // the last one stays, for downloads already under way
const PICTURES_AT_ONCE = 5;
const SAMPLE_QUESTIONS = 20; // per subject for Free students, when the site sets no limit of its own

export interface BuildReport {
  startedAt: Date;
  finishedAt: Date | null;
  built: string[];
  unchanged: number;
  failed: { subject: string; reason: string }[];
}

interface SubjectRow {
  id: string;
  code: string;
  name: string;
}

/** Makes and serves the question packs the apps download. */
@Injectable()
export class PacksService {
  private readonly logger = new Logger(PacksService.name);
  private report: BuildReport | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly upload: UploadService,
    private readonly settings: SettingsService,
  ) {}

  /** The newest pack of each active subject, without the file itself. */
  private latest(kind: PackKind) {
    return this.prisma.questionPack.findMany({
      where: { kind, subject: { isActive: true } },
      orderBy: [{ subjectId: 'asc' }, { version: 'desc' }],
      distinct: ['subjectId'],
      select: {
        id: true, version: true, questionCount: true, leftOut: true, size: true, sha256: true, key: true, createdAt: true,
        subject: { select: { id: true, code: true, name: true, sortOrder: true } },
      },
    });
  }

  /** What an app may download. It fetches only the versions it doesn't have. */
  async manifest(kind: PackKind) {
    const packs = await this.latest(kind);
    return {
      format: PACK_FORMAT,
      kind,
      packs: packs.map((p) => ({
        id: p.id,
        subject: { id: p.subject.id, code: p.subject.code, name: p.subject.name },
        version: p.version,
        questions: p.questionCount,
        size: p.size,
        sha256: p.sha256,
        key: Buffer.from(p.key).toString('base64'),
      })),
    };
  }

  async file(id: string, allowed: PackKind): Promise<Buffer> {
    const pack = await this.prisma.questionPack.findUnique({ where: { id }, select: { kind: true, data: true } });
    if (!pack) throw new NotFoundException({ error: 'PACK_REPLACED', message: 'This pack has been replaced. Check for the new one.' });
    if (pack.kind === 'FULL' && allowed !== 'FULL') {
      throw new ForbiddenException({ error: 'PREMIUM_NEEDED', message: 'This pack is part of Premium.' });
    }
    return Buffer.from(pack.data);
  }

  async status() {
    const packs = await this.latest('FULL');
    return {
      report: this.report,
      packs: packs
        .sort((a, b) => a.subject.sortOrder - b.subject.sortOrder || a.subject.name.localeCompare(b.subject.name))
        .map((p) => ({
          id: p.id, subject: p.subject.name, version: p.version, questions: p.questionCount,
          leftOut: p.leftOut, size: p.size, createdAt: p.createdAt,
        })),
    };
  }

  /** Runs in the background: pictures can take longer than a request may. */
  start(): { started: boolean } {
    if (this.building) return { started: false };
    void this.buildAll().catch((err) => this.logger.error('Building packs failed', err instanceof Error ? err.stack : String(err)));
    return { started: true };
  }

  /** One subject at a time, to keep memory low. One that fails keeps its last good pack. */
  async buildAll(): Promise<BuildReport | null> {
    if (this.building) return null;
    const report: BuildReport = { startedAt: new Date(), finishedAt: null, built: [], unchanged: 0, failed: [] };
    this.report = report;
    try {
      const subjects = await this.prisma.subject.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, code: true, name: true },
      });
      for (const subject of subjects) {
        try {
          if (await this.build(subject)) report.built.push(subject.name);
          else report.unchanged++;
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          report.failed.push({ subject: subject.name, reason });
          this.logger.warn(`Pack for ${subject.name} failed: ${reason}`);
        }
      }
    } finally {
      report.finishedAt = new Date();
    }
    this.logger.log(`Packs: ${report.built.length} built, ${report.unchanged} unchanged, ${report.failed.length} failed`);
    return report;
  }

  private get building(): boolean {
    return this.report !== null && this.report.finishedAt === null;
  }

  /** True if a new version was made; false if nothing changed or the subject has no questions. */
  private async build(subject: SubjectRow): Promise<boolean> {
    const all = await this.read(subject);
    const full = await this.buildKind(subject, 'FULL', all);
    const sample = await this.buildKind(subject, 'SAMPLE', { ...all, questions: await this.sampleOf(all.questions) });
    return full || sample;
  }

  /** The same few questions each time, so a Free student can't collect the bank by downloading again. */
  private async sampleOf(questions: PackQuestion[]): Promise<PackQuestion[]> {
    const { enabled, perSubject } = await this.settings.getFreeQuota();
    return questions
      .filter((q) => q.examType !== 'POST_UTME') // Post-UTME papers are Premium
      .map((q) => ({ q, rank: sha256(q.id) }))
      .sort((a, b) => a.rank.localeCompare(b.rank))
      .slice(0, enabled ? perSubject : SAMPLE_QUESTIONS)
      .map(({ q }) => q);
  }

  private async buildKind(
    subject: SubjectRow,
    kind: PackKind,
    { questions, topics, prose, pictureOf }: Awaited<ReturnType<PacksService['read']>>,
  ): Promise<boolean> {
    const used = new Map(questions.flatMap((q) => (pictureOf.has(q.id) ? [[q.id, pictureOf.get(q.id)!] as const] : [])));
    const sourceHash = sha256(JSON.stringify([PACK_FORMAT, subject, topics, prose, questions, [...used]]));
    const last = await this.prisma.questionPack.findFirst({
      where: { subjectId: subject.id, kind },
      orderBy: { version: 'desc' },
      select: { version: true, sourceHash: true, leftOut: true },
    });
    const same = last?.sourceHash === sourceHash;
    // With pictures missing last time, look again: one may have been uploaded since.
    if (last ? same && last.leftOut === 0 : questions.length === 0) return false;

    const pictures = await this.loadPictures([...new Set(used.values())]);
    const images: PackContents['images'] = {};
    const ready = questions.flatMap((q) => {
      const url = used.get(q.id);
      if (!url) return [q];
      const picture = pictures.get(url);
      if (!picture) return [];
      const name = sha256(url).slice(0, 24);
      images[name] = picture;
      return [{ ...q, image: name }];
    });
    const leftOut = questions.length - ready.length;
    if (same && leftOut === last?.leftOut) return false;

    const { key, data } = sealPack({ format: PACK_FORMAT, subject, topics, prose, questions: ready, images });
    const version = (last?.version ?? 0) + 1;
    await this.prisma.$transaction([
      this.prisma.questionPack.create({
        data: {
          subjectId: subject.id, kind, version, sourceHash, questionCount: ready.length, leftOut,
          size: data.length, sha256: sha256(data), key: new Uint8Array(key), data: new Uint8Array(data),
        },
        select: { id: true },
      }),
      this.prisma.questionPack.deleteMany({ where: { subjectId: subject.id, kind, version: { lte: version - KEEP_VERSIONS } } }),
    ]);
    return true;
  }

  /** Always in the same order, so unchanged questions give the same hash. */
  private async read(subject: SubjectRow) {
    const rows = await this.prisma.question.findMany({
      where: { subjectId: subject.id, isPublished: true, isFlagged: false },
      orderBy: { id: 'asc' },
      select: {
        id: true, text: true, imageUrl: true, year: true, school: true, examType: true, difficulty: true, topicId: true, proseTextId: true,
        options: { orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }], select: { id: true, label: true, text: true, isCorrect: true } },
        explanation: { select: { text: true } },
      },
    });
    const pictureOf = new Map<string, string>();
    const questions: PackQuestion[] = [];
    for (const { imageUrl, explanation, ...q } of rows) {
      if (q.options.length < 2 || q.options.filter((o) => o.isCorrect).length !== 1) continue;
      if (imageUrl) pictureOf.set(q.id, imageUrl);
      questions.push({ ...q, image: null, explanation: explanation?.text ?? null });
    }
    const topics = await this.prisma.topic.findMany({
      where: { subjectId: subject.id, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true },
    });
    const prose = subject.code !== ENGLISH_CODE ? [] : await this.prisma.proseText.findMany({
      where: { isPublished: true },
      orderBy: { id: 'asc' },
      select: {
        id: true, title: true, author: true, year: true, summary: true, themes: true,
        sections: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { title: true, content: true } },
      },
    });
    return { questions, topics, prose, pictureOf };
  }

  private async loadPictures(urls: string[]): Promise<Map<string, PackImage | null>> {
    const found = new Map<string, PackImage | null>();
    for (let i = 0; i < urls.length; i += PICTURES_AT_ONCE) {
      await Promise.all(urls.slice(i, i + PICTURES_AT_ONCE).map(async (url) => found.set(url, await loadPackImage(url, this.upload))));
    }
    return found;
  }
}
