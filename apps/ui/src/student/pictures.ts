import { useEffect, useRef, useState } from 'react';
import { api, codeOf } from '../api';

interface Picture { type: string; base64: string }

/**
 * Fetches pictures one at a time, the one on screen first, so the exam opens at once.
 * The rest follow, so they are here if the main computer is lost for a while.
 */
export function usePictures(questions: readonly { id: string; image: string | null }[], current: string, path: string, token: string) {
  const [pictures, setPictures] = useState<Record<string, Picture>>({});
  const showing = useRef(current);
  showing.current = current;
  useEffect(() => {
    let stop = false;
    const left = new Set(questions.filter((q) => q.image).map((q) => q.id));
    const fetchAll = async () => {
      while (left.size && !stop) {
        const id = left.has(showing.current) ? showing.current : [...left][0];
        try {
          const picture = await api<Picture>('GET', `${path}/pictures/${id}`, { token });
          left.delete(id);
          if (!stop) setPictures((all) => ({ ...all, [id]: picture }));
        } catch (err) {
          if (codeOf(err) === 'no-picture') left.delete(id);
          // Paused, or the main computer is away for now.
          else await new Promise((done) => setTimeout(done, 2000));
        }
      }
    };
    void fetchAll();
    return () => { stop = true; };
  }, [path, token]);
  return pictures;
}
