/** The papers come subject by subject. Says where each one starts and ends. */
export function subjectsOf(questions: readonly { subject: { id: string; name: string } }[]) {
  const subjects: { id: string; name: string; from: number; to: number }[] = [];
  questions.forEach(({ subject }, i) => {
    const last = subjects[subjects.length - 1];
    if (last?.id === subject.id) last.to = i + 1;
    else subjects.push({ ...subject, from: i, to: i + 1 });
  });
  return subjects;
}
