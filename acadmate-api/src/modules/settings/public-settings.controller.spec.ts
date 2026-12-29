import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { AddressInfo } from 'node:net';
import { PublicSettingsController } from './public-settings.controller';
import { SettingsService } from './settings.service';

describe('GET /public/utme-date', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const testModule = await Test.createTestingModule({
      controllers: [PublicSettingsController],
      providers: [{ provide: SettingsService, useValue: { getUtmeDate: async () => ({ date: '2027-03-15' }) } }],
    }).compile();
    app = testModule.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
  });

  afterAll(() => app.close());

  it('answers a visitor who is not signed in', async () => {
    const { port } = app.getHttpServer().address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/public/utme-date`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ date: '2027-03-15' });
  });
});
