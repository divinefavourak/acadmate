import { useMemo } from 'react';
import MathText from '@/app/components/MathText';
import { previousWithPassage, splitPassage } from '@/lib/passage';

interface Props {
  text: string;
  /** Null while it is still coming. */
  picture: { type: string; base64: string } | null | undefined;
  hasPicture: boolean;
  /** The texts around it, and its place among them, to say when a passage is the same as before. */
  texts?: string[];
  index?: number;
}

/** A question's passage, words and picture. */
export function QuestionText({ text, picture, hasPicture, texts, index = 0 }: Props) {
  const passage = useMemo(() => splitPassage(text), [text]);
  const same = passage && texts && previousWithPassage(texts, index, passage.passage);
  return (
    <>
      {passage && (
        <details open className="passage" key={text}>
          <summary>Passage{same ? `, same as question ${same}` : ''}</summary>
          <div className="intro"><MathText text={passage.intro} /></div>
          <MathText text={passage.passage} />
        </details>
      )}
      <div className="text"><MathText text={passage ? passage.stem : text} /></div>
      {picture && /^image\/(png|jpeg|webp|gif)$/.test(picture.type) && <img src={`data:${picture.type};base64,${picture.base64}`} alt="Diagram for this question" />}
      {hasPicture && !picture && <p role="status">The picture is loading…</p>}
    </>
  );
}
