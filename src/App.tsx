import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Header } from './components/Header';
import { ImageUploader } from './components/ImageUploader';
import { LoadingIndicator } from './components/LoadingIndicator';
import { ResultCard } from './components/ResultCard';
import { BatchQueuePanel } from './components/BatchQueuePanel';
import {
  analyzeBookImage,
  DEFAULT_MODEL,
  DEFAULT_PROMPT_TEMPLATE,
  normalizeModel,
} from './services/geminiService';
import {
  AppStatus,
  BookAnalysisResult,
  AppSettings,
  HistoryEntry,
  BatchItem,
  UploadMode,
} from './types';
import useLocalStorage from './hooks/useLocalStorage';
import { SettingsScreen } from './components/SettingsScreen';
import { HistoryScreen } from './components/HistoryScreen';
import { Footer } from './components/Footer';

const defaultSettings: AppSettings = {
  theme: 'dark',
  model: DEFAULT_MODEL,
  prompt: DEFAULT_PROMPT_TEMPLATE,
  useWebSearch: false,
};

type ViewState = 'main' | 'history' | 'settings';

const createThumbnail = (file: File, maxSize: number, quality: number): Promise<string> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxSize) {
            height *= maxSize / width;
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width *= maxSize / height;
            height = maxSize;
          }
        }
        canvas.width = Math.round(width);
        canvas.height = Math.round(height);
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        try {
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch {
          resolve('');
        }
      };
      img.onerror = () => resolve('');
      img.src = (e.target?.result as string) || '';
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const App: React.FC = () => {
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const handleStorageError = useCallback((message: string) => {
    setStorageWarning(message);
  }, []);

  const [settings, setSettings] = useLocalStorage<AppSettings>(
    'bookValuerSettings',
    defaultSettings,
    handleStorageError
  );
  const [history, setHistory] = useLocalStorage<HistoryEntry[]>(
    'bookValuerHistory',
    [],
    handleStorageError
  );
  const [status, setStatus] = useState<AppStatus>(AppStatus.Idle);
  const [currentResult, setCurrentResult] = useState<BookAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Batch mode state
  const [uploadMode, setUploadMode] = useState<UploadMode>('single');
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [viewingFromBatch, setViewingFromBatch] = useState(false);

  const batchItemsRef = useRef<BatchItem[]>(batchItems);
  const settingsRef = useRef<AppSettings>(settings);
  const batchDefaultsRef = useRef<{ condition: string; comment: string }>({
    condition: 'Хорошее',
    comment: '',
  });
  const isProcessingRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const singleRequestIdRef = useRef(0);

  useEffect(() => {
    batchItemsRef.current = batchItems;
  }, [batchItems]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Migrate any outdated model saved in localStorage to a currently supported model
  useEffect(() => {
    const normalized = normalizeModel(settings.model);
    if (settings.model !== normalized) {
      setSettings((prev) => ({ ...prev, model: normalized }));
    }
  }, [settings.model, setSettings]);

  // --- Routing Logic ---

  const getHashView = (): ViewState => {
    const hash = window.location.hash.replace(/^#/, '');
    if (hash === 'settings' || hash === 'history') return hash;
    return 'main';
  };

  const [view, setView] = useState<ViewState>(getHashView);

  useEffect(() => {
    const handleHashChange = () => {
      setView(getHashView());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigateTo = (newView: ViewState) => {
    if (newView === 'main') {
      window.location.hash = '';
    } else {
      window.location.hash = newView;
    }
  };

  // --- Theme Logic ---

  useEffect(() => {
    const root = window.document.documentElement;
    const isDark =
      settings.theme === 'dark' ||
      (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('dark', isDark);
  }, [settings.theme]);

  // --- Single Book Analysis ---

  const handleImageAnalysis = useCallback(
    async (files: File[], condition: string, comment: string) => {
      const requestId = ++singleRequestIdRef.current;
      setViewingFromBatch(false);
      setStatus(AppStatus.Analyzing);
      setCurrentResult(null);
      setError(null);

      if (view !== 'main') navigateTo('main');

      try {
        const [thumbnailBase64, result] = await Promise.all([
          files.length > 0 ? createThumbnail(files[0], 100, 0.5) : Promise.resolve(''),
          analyzeBookImage(
            files,
            condition,
            comment,
            settings.model,
            settings.prompt,
            Boolean(settings.useWebSearch)
          ),
        ]);

        const newHistoryEntry: HistoryEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          result,
          images: thumbnailBase64 ? [thumbnailBase64] : [],
          timestamp: Date.now(),
        };
        setHistory((prevHistory) => [newHistoryEntry, ...prevHistory].slice(0, 50));

        if (singleRequestIdRef.current !== requestId) return;
        setCurrentResult(result);
        setStatus(AppStatus.Success);
      } catch (err: unknown) {
        if (singleRequestIdRef.current !== requestId) return;
        const message = err instanceof Error ? err.message : 'Произошла неизвестная ошибка.';
        setError(message);
        setStatus(AppStatus.Error);
      }
    },
    [settings.model, settings.prompt, settings.useWebSearch, setHistory, view]
  );

  // --- Sequential Batch Queue ---

  const updateBatchItems = useCallback((updater: (prev: BatchItem[]) => BatchItem[]) => {
    const next = updater(batchItemsRef.current);
    batchItemsRef.current = next;
    setBatchItems(next);
  }, []);

  const runBatchLoop = useCallback(async () => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;
    stopRequestedRef.current = false;
    setIsBatchRunning(true);

    try {
      while (!stopRequestedRef.current) {
        const nextItem = batchItemsRef.current.find((item) => item.status === 'pending');
        if (!nextItem) break;

        updateBatchItems((prev) =>
          prev.map((item) =>
            item.id === nextItem.id ? { ...item, status: 'processing', error: undefined } : item
          )
        );

        try {
          const [thumbnailBase64, result] = await Promise.all([
            createThumbnail(nextItem.file, 100, 0.5),
            analyzeBookImage(
              [nextItem.file],
              nextItem.condition,
              nextItem.comment,
              settingsRef.current.model,
              settingsRef.current.prompt,
              Boolean(settingsRef.current.useWebSearch)
            ),
          ]);

          const historyId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          const newHistoryEntry: HistoryEntry = {
            id: historyId,
            result,
            images: thumbnailBase64 ? [thumbnailBase64] : [],
            timestamp: Date.now(),
          };
          setHistory((prevHistory) => [newHistoryEntry, ...prevHistory].slice(0, 50));

          updateBatchItems((prev) =>
            prev.map((item) =>
              item.id === nextItem.id
                ? { ...item, status: 'done', result, historyId, error: undefined }
                : item
            )
          );
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : 'Произошла ошибка при оценке.';
          updateBatchItems((prev) =>
            prev.map((item) =>
              item.id === nextItem.id ? { ...item, status: 'error', error: message } : item
            )
          );
        }

        const hasMore = batchItemsRef.current.some((item) => item.status === 'pending');
        if (hasMore && !stopRequestedRef.current) {
          await sleep(350);
        }
      }
    } finally {
      isProcessingRef.current = false;
      setIsBatchRunning(false);
    }
  }, [setHistory, updateBatchItems]);

  const enqueueBatchFiles = useCallback(
    (files: File[], condition: string, comment: string, autoStart: boolean) => {
      const accepted = files.filter((file) => file.type.startsWith('image/'));
      if (accepted.length === 0) return;

      const existing = batchItemsRef.current;
      const uniqueFiles = accepted.filter(
        (file) =>
          !existing.some(
            (item) =>
              item.file.name === file.name &&
              item.file.size === file.size &&
              item.file.lastModified === file.lastModified
          )
      );
      if (uniqueFiles.length === 0) return;

      const newItems: BatchItem[] = uniqueFiles.map((file, index) => ({
        id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: null,
        condition,
        comment,
        status: 'pending',
      }));

      updateBatchItems((prev) => [...prev, ...newItems]);

      // Generate small previews asynchronously without blocking the queue
      newItems.forEach((created) => {
        createThumbnail(created.file, 160, 0.7).then((previewUrl) => {
          if (!previewUrl) return;
          updateBatchItems((prev) =>
            prev.map((item) => (item.id === created.id ? { ...item, previewUrl } : item))
          );
        });
      });

      if (autoStart) {
        void runBatchLoop();
      }
    },
    [runBatchLoop, updateBatchItems]
  );

  const handleStartBatch = useCallback(
    (files: File[], condition: string, comment: string) => {
      batchDefaultsRef.current = { condition, comment };
      setUploadMode('batch');
      setViewingFromBatch(false);
      setStatus(AppStatus.Idle);
      setCurrentResult(null);
      setError(null);
      enqueueBatchFiles(files, condition, comment, true);
    },
    [enqueueBatchFiles]
  );

  const handleAddFilesToBatch = useCallback(
    (files: File[]) => {
      enqueueBatchFiles(
        files,
        batchDefaultsRef.current.condition,
        batchDefaultsRef.current.comment,
        isProcessingRef.current
      );
    },
    [enqueueBatchFiles]
  );

  const handleStopBatch = useCallback(() => {
    stopRequestedRef.current = true;
  }, []);

  const handleRetryBatchItem = useCallback(
    (id: string) => {
      updateBatchItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: 'pending', error: undefined } : item
        )
      );
      void runBatchLoop();
    },
    [runBatchLoop, updateBatchItems]
  );

  const handleRetryAllBatchErrors = useCallback(() => {
    updateBatchItems((prev) =>
      prev.map((item) =>
        item.status === 'error' ? { ...item, status: 'pending', error: undefined } : item
      )
    );
    void runBatchLoop();
  }, [runBatchLoop, updateBatchItems]);

  const handleRemoveBatchItem = useCallback(
    (id: string) => {
      updateBatchItems((prev) => prev.filter((item) => item.id !== id));
    },
    [updateBatchItems]
  );

  const handleClearBatch = useCallback(() => {
    stopRequestedRef.current = true;
    updateBatchItems(() => []);
    setViewingFromBatch(false);
  }, [updateBatchItems]);

  const handleOpenBatchResult = useCallback((item: BatchItem) => {
    if (!item.result) return;
    setCurrentResult(item.result);
    setViewingFromBatch(true);
    setStatus(AppStatus.Success);
    navigateTo('main');
  }, []);

  const handleBackToBatch = useCallback(() => {
    setViewingFromBatch(false);
    setCurrentResult(null);
    setStatus(AppStatus.Idle);
  }, []);

  const handleHomeClick = useCallback(() => {
    singleRequestIdRef.current += 1;
    navigateTo('main');
    setViewingFromBatch(false);
    setCurrentResult(null);
    setError(null);
    setStatus(AppStatus.Idle);

    // If no batch is actively running, clear finished/errored queue items to return to the fresh upload screen
    if (!isProcessingRef.current && batchItemsRef.current.length > 0) {
      updateBatchItems(() => []);
    }
  }, [updateBatchItems]);

  const handleReset = useCallback(() => {
    singleRequestIdRef.current += 1;
    setViewingFromBatch(false);
    setStatus(AppStatus.Idle);
    setCurrentResult(null);
    setError(null);
  }, []);

  const viewHistoryItem = (item: HistoryEntry) => {
    setViewingFromBatch(false);
    setCurrentResult(item.result);
    setStatus(AppStatus.Success);
    navigateTo('main');
  };

  // --- Render ---

  const batchDoneCount = batchItems.filter((i) => i.status === 'done').length;

  const renderMainView = () => {
    switch (status) {
      case AppStatus.Analyzing:
        return <LoadingIndicator />;
      case AppStatus.Success:
        return currentResult ? (
          <ResultCard
            result={currentResult}
            onReset={handleReset}
            onBackToBatch={viewingFromBatch && batchItems.length > 0 ? handleBackToBatch : undefined}
          />
        ) : null;
      case AppStatus.Error:
        return (
          <div className="w-full max-w-lg mx-auto text-center p-6 bg-red-50 dark:bg-red-900/50 border border-red-200 dark:border-red-800 rounded-lg">
            <h3 className="text-lg font-semibold text-red-800 dark:text-red-200">Ошибка</h3>
            <p className="text-red-700 dark:text-red-300 mt-2 mb-4">{error}</p>
            <button
              onClick={handleReset}
              className="px-4 py-2 bg-red-600 text-white font-semibold rounded-lg shadow-md hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500 transition-all"
            >
              Попробовать снова
            </button>
          </div>
        );
      case AppStatus.Idle:
      default:
        if (batchItems.length > 0) {
          return (
            <BatchQueuePanel
              items={batchItems}
              isRunning={isBatchRunning}
              onStart={() => void runBatchLoop()}
              onStop={handleStopBatch}
              onRetryItem={handleRetryBatchItem}
              onRetryAllErrors={handleRetryAllBatchErrors}
              onRemoveItem={handleRemoveBatchItem}
              onAddFiles={handleAddFilesToBatch}
              onOpenResult={handleOpenBatchResult}
              onClear={handleClearBatch}
              onOpenHistory={() => navigateTo('history')}
            />
          );
        }
        return (
          <ImageUploader
            mode={uploadMode}
            onModeChange={setUploadMode}
            onAnalyze={handleImageAnalysis}
            onStartBatch={handleStartBatch}
            disabled={false}
          />
        );
    }
  };

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-200 transition-colors duration-200">
      <Header
        onHomeClick={handleHomeClick}
        onSettingsClick={() => navigateTo('settings')}
        onHistoryClick={() => navigateTo('history')}
      />
      {storageWarning && (
        <div className="bg-amber-50 dark:bg-amber-900/40 border-b border-amber-200 dark:border-amber-800 px-4 py-2 text-sm text-amber-800 dark:text-amber-200 flex items-center justify-center gap-3">
          <span>{storageWarning}</span>
          <button
            onClick={() => setStorageWarning(null)}
            aria-label="Скрыть предупреждение"
            className="font-bold hover:opacity-75"
          >
            &times;
          </button>
        </div>
      )}
      {isBatchRunning && status !== AppStatus.Idle && (
        <div className="bg-indigo-50 dark:bg-indigo-900/30 border-b border-indigo-200 dark:border-indigo-800 px-4 py-2 text-sm text-indigo-800 dark:text-indigo-200 flex items-center justify-center gap-3">
          <span>
            Пакетная оценка: готово {batchDoneCount} из {batchItems.length}
          </span>
          <button
            onClick={handleBackToBatch}
            className="font-semibold underline hover:opacity-80"
          >
            К очереди
          </button>
        </div>
      )}
      <main className="flex-grow container mx-auto px-4 py-8 sm:py-12 flex items-center justify-center">
        {renderMainView()}
      </main>
      <Footer onHistoryClick={() => navigateTo('history')} onSettingsClick={() => navigateTo('settings')} />

      {view === 'settings' && (
        <SettingsScreen
          settings={settings}
          onSave={setSettings}
          onBack={() => navigateTo('main')}
        />
      )}
      {view === 'history' && (
        <HistoryScreen
          history={history}
          onViewItem={viewHistoryItem}
          onBack={() => navigateTo('main')}
        />
      )}
    </div>
  );
};

export default App;