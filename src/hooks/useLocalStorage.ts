import { useState, useCallback, useRef, useEffect } from 'react';

function useLocalStorage<T>(
  key: string,
  initialValue: T,
  onError?: (message: string) => void
): [T, (value: T | ((val: T) => T)) => void] {
  const [storedValue, setStoredValue] = useState<T>(() => {
    if (typeof window === 'undefined') {
      return initialValue;
    }
    try {
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.error('Error reading localStorage:', error);
      return initialValue;
    }
  });

  const valueRef = useRef<T>(storedValue);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    valueRef.current = storedValue;
  }, [storedValue]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const setValue = useCallback(
    (value: T | ((val: T) => T)) => {
      try {
        const valueToStore = value instanceof Function ? value(valueRef.current) : value;
        valueRef.current = valueToStore;

        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem(key, JSON.stringify(valueToStore));
          } catch (storageError) {
            console.error('Error saving to localStorage:', storageError);
            onErrorRef.current?.(
              'Хранилище браузера заполнено — новые записи могут не сохраниться после перезагрузки.'
            );
          }
        }

        setStoredValue(valueToStore);
      } catch (error) {
        console.error('Unexpected error in useLocalStorage:', error);
      }
    },
    [key]
  );

  return [storedValue, setValue];
}

export default useLocalStorage;
