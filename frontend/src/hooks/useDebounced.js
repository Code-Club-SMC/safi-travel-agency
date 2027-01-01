import { useEffect, useState } from 'react';

// The value as it was when typing last paused, so the server is not asked at every key.
export function useDebounced(value) {
  const [held, setHeld] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setHeld(value), 350);
    return () => clearTimeout(timer);
  }, [value]);
  return held;
}
