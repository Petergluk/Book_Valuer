import React, { useRef, useState } from 'react';
import { BatchItem } from '../types';
import { UploadIcon } from './icons/UploadIcon';
import { CameraIcon } from './icons/CameraIcon';
import { CameraModal } from './CameraModal';

interface BatchQueuePanelProps {
  items: BatchItem[];
  isRunning: boolean;
  onStart: () => void;
  onStop: () => void;
  onRetryItem: (id: string) => void;
  onRetryAllErrors: () => void;
  onRemoveItem: (id: string) => void;
  onAddFiles: (files: File[]) => void;
  onOpenResult: (item: BatchItem) => void;
  onClear: () => void;
  onOpenHistory: () => void;
}

const StatusBadge: React.FC<{ status: BatchItem['status'] }> = ({ status }) => {
  switch (status) {
    case 'processing':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400">
          <span className="w-3 h-3 border-2 border-indigo-200 dark:border-indigo-800 border-t-indigo-600 dark:border-t-indigo-400 rounded-full animate-spin" />
          Оценивается...
        </span>
      );
    case 'done':
      return (
        <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
          Готово
        </span>
      );
    case 'error':
      return (
        <span className="text-xs font-medium text-red-600 dark:text-red-400">
          Ошибка
        </span>
      );
    case 'pending':
    default:
      return (
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          В очереди
        </span>
      );
  }
};

export const BatchQueuePanel: React.FC<BatchQueuePanelProps> = ({
  items,
  isRunning,
  onStart,
  onStop,
  onRetryItem,
  onRetryAllErrors,
  onRemoveItem,
  onAddFiles,
  onOpenResult,
  onClear,
  onOpenHistory,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showCamera, setShowCamera] = useState(false);

  const totalCount = items.length;
  const doneCount = items.filter((i) => i.status === 'done').length;
  const errorCount = items.filter((i) => i.status === 'error').length;
  const pendingCount = items.filter((i) => i.status === 'pending').length;
  const processedCount = doneCount + errorCount;
  const progressPercent = totalCount > 0 ? Math.round((processedCount / totalCount) * 100) : 0;

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files.length > 0) {
      onAddFiles(Array.from(event.target.files));
    }
    if (event.target) {
      event.target.value = '';
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto bg-white dark:bg-slate-900 rounded-xl shadow-lg p-6 space-y-5 animate-fade-in">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleFileChange}
      />

      {showCamera && (
        <CameraModal
          onCapture={(files) => {
            onAddFiles(files);
            setShowCamera(false);
          }}
          onClose={() => setShowCamera(false)}
        />
      )}

      {/* Header & Progress */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-slate-800 dark:text-white">
              Пакетная оценка
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Готово {doneCount} из {totalCount}
              {errorCount > 0 ? ` · ошибок: ${errorCount}` : ''}
              {isRunning ? ' · идёт обработка по очереди' : ''}
            </p>
          </div>
          {doneCount > 0 && (
            <button
              onClick={onOpenHistory}
              className="text-sm px-3 py-1.5 bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 rounded-md hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors font-medium"
            >
              Открыть историю ({doneCount})
            </button>
          )}
        </div>

        <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-indigo-600 transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {isRunning ? (
          <button
            onClick={onStop}
            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            Остановить
          </button>
        ) : (
          pendingCount > 0 && (
            <button
              onClick={onStart}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {processedCount > 0 ? `Продолжить (${pendingCount})` : `Запустить (${pendingCount})`}
            </button>
          )
        )}

        {!isRunning && errorCount > 0 && (
          <button
            onClick={onRetryAllErrors}
            className="px-4 py-2 bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/60 text-sm font-semibold rounded-lg transition-colors"
          >
            Повторить ошибки ({errorCount})
          </button>
        )}

        <button
          onClick={() => fileInputRef.current?.click()}
          className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-1.5"
        >
          <UploadIcon className="w-4 h-4" />
          Добавить фото
        </button>

        <button
          onClick={() => setShowCamera(true)}
          className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-1.5"
        >
          <CameraIcon className="w-4 h-4" />
          Камера
        </button>

        {!isRunning && (
          <button
            onClick={onClear}
            className="ml-auto px-3 py-2 text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors"
          >
            Новая пачка
          </button>
        )}
      </div>

      {/* Queue List */}
      <ul className="space-y-2.5 max-h-[60vh] overflow-y-auto pr-1">
        {items.map((item, idx) => {
          const isDone = item.status === 'done' && item.result;
          return (
            <li
              key={item.id}
              className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-50/60 dark:bg-slate-800/40"
            >
              <div className="w-14 h-16 rounded overflow-hidden flex-shrink-0 bg-slate-200 dark:bg-slate-700 relative">
                {item.previewUrl ? (
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-500">
                    #{idx + 1}
                  </div>
                )}
              </div>

              <div className="flex-grow min-w-0 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-sm text-slate-800 dark:text-slate-100 truncate">
                    {isDone ? item.result!.bookDetails.title : item.file.name}
                  </p>
                  <div className="flex-shrink-0">
                    <StatusBadge status={item.status} />
                  </div>
                </div>

                {isDone && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {item.result!.bookDetails.author}
                    {' · '}
                    <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                      {item.result!.priceAnalysis.suggestedPrice} ₽
                    </span>
                    {item.result!.bookDetails.circulation
                      ? ` · Тираж: ${item.result!.bookDetails.circulation}`
                      : ''}
                  </p>
                )}

                {item.status === 'error' && item.error && (
                  <p className="text-xs text-red-600 dark:text-red-400 break-words">
                    {item.error}
                  </p>
                )}

                <div className="flex items-center gap-3 pt-1">
                  {isDone && (
                    <button
                      onClick={() => onOpenResult(item)}
                      className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Открыть объявление
                    </button>
                  )}

                  {item.status === 'error' && (
                    <button
                      onClick={() => onRetryItem(item.id)}
                      className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Повторить
                    </button>
                  )}

                  {item.status !== 'processing' && (
                    <button
                      onClick={() => onRemoveItem(item.id)}
                      className="text-xs text-slate-400 hover:text-red-500 transition-colors"
                    >
                      Убрать
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
        Каждая готовая книга сразу сохраняется в историю — можно не ждать окончания всей очереди.
      </p>
    </div>
  );
};
