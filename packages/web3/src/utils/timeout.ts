import { useEffect, useRef } from "react";

// https://usehooks-typescript.com/react-hook/use-interval
// @public comment is to suppress invalid knip warning https://knip.dev/reference/jsdoc-tsdoc-tags#public
/** @public */
export function useInterval(callback: () => void, delay: number | null) {
  const savedCallback = useRef<() => void | null>(null);

  // Remember the latest callback.
  useEffect(() => {
    savedCallback.current = callback;
  });

  // Set up the interval.
  useEffect(() => {
    const tick = () => {
      if (
        typeof savedCallback?.current !== "undefined" &&
        savedCallback?.current
      ) {
        savedCallback?.current();
      }
    };

    if (delay !== null) {
      const id = setInterval(tick, delay);
      return () => clearInterval(id);
    }

    return undefined;
  }, [delay]);
}
