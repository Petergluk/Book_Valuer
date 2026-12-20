import React, { useState, useEffect } from 'react';
import { AppSettings } from '../types';
import { AVAILABLE_MODELS, normalizeModel } from '../services/geminiService';

interface SettingsScreenProps {
  settings: AppSettings;
  onSave: (newSettings: AppSettings) => void;
  onBack: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({ settings, onSave, onBack }) => {
  const [currentSettings, setCurrentSettings] = useState<AppSettings>(() => ({
    ...settings,
    model: normalizeModel(settings.model),
    useWebSearch: Boolean(settings.useWebSearch),
  }));

  useEffect(() => {
    setCurrentSettings({
      ...settings,
      model: normalizeModel(settings.model),
      useWebSearch: Boolean(settings.useWebSearch),
    });
  }, [settings]);

  const handleSave = () => {
    onSave({
      ...currentSettings,
      model: normalizeModel(currentSettings.model),
      useWebSearch: Boolean(currentSettings.useWebSearch),
    });
    onBack();
  };

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setCurrentSettings((prev) => ({ ...prev, [name]: value }));
  };

  return (
    <div
      onClick={onBack}
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 animate-fade-in"
      aria-modal="true"
      role="dialog"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl mx-auto bg-white dark:bg-slate-900 rounded-xl shadow-xl p-6 sm:p-8 space-y-6 flex flex-col max-h-[90vh]"
      >
        <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-700 pb-4">
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Настройки</h2>
          <button
            onClick={onBack}
            aria-label="Закрыть"
            className="p-2 -mr-2 rounded-full text-2xl leading-none hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
          >
            &times;
          </button>
        </div>

        <div className="space-y-6 flex-grow overflow-y-auto pr-2">
          <div className="space-y-2">
            <label htmlFor="theme-select" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              Тема оформления
            </label>
            <select
              id="theme-select"
              name="theme"
              value={currentSettings.theme}
              onChange={handleChange}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 dark:text-white"
            >
              <option value="system">Системная</option>
              <option value="light">Светлая</option>
              <option value="dark">Темная</option>
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="model-select" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              Модель Gemini
            </label>
            <select
              id="model-select"
              name="model"
              value={currentSettings.model}
              onChange={handleChange}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 dark:text-white"
            >
              {AVAILABLE_MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              При временной ошибке или перегрузке запрос автоматически переключится на резервную модель.
            </p>
          </div>

          <div className="flex items-start justify-between gap-4 p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="space-y-1">
              <label
                htmlFor="web-search-toggle"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Искать реальные цены в интернете
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Модель проверит объявления через Google Поиск (Alib.ru, LibeX, Avito, Meshok, FindBook). Если выключить — оценка идёт быстрее, особенно в пакетном режиме, и экономится лимит бесплатного тарифа.
              </p>
            </div>
            <button
              id="web-search-toggle"
              type="button"
              role="switch"
              aria-checked={Boolean(currentSettings.useWebSearch)}
              onClick={() =>
                setCurrentSettings((prev) => ({
                  ...prev,
                  useWebSearch: !prev.useWebSearch,
                }))
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 dark:focus:ring-offset-slate-900 ${
                currentSettings.useWebSearch ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-600'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                  currentSettings.useWebSearch ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="space-y-2">
            <label htmlFor="prompt-textarea" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              Шаблон промпта (User Prompt)
            </label>
            <textarea
              id="prompt-textarea"
              name="prompt"
              rows={8}
              value={currentSettings.prompt}
              onChange={handleChange}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 font-mono text-sm text-slate-900 dark:text-white"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Используйте <code>{'{{condition}}'}</code> для подстановки состояния книги.
            </p>
          </div>
        </div>

        <div className="flex justify-end items-center gap-4 pt-4 border-t border-slate-200 dark:border-slate-700">
          <button
            onClick={handleSave}
            className="px-5 py-2 bg-indigo-600 text-white font-semibold rounded-lg shadow-md hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition-colors"
          >
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
};