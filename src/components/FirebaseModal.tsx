import React, { useState, useEffect } from 'react';
import { FirebaseConfigType } from '../types/game';
import { getSavedFirebaseConfig, saveFirebaseConfig } from '../services/gameSync';
import { X, Check, Database } from 'lucide-react';

interface FirebaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigApplied: () => void;
}

export const FirebaseModal: React.FC<FirebaseModalProps> = ({
  isOpen,
  onClose,
  onConfigApplied,
}) => {
  const [configText, setConfigText] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'config' | 'guide'>('config');
  const [statusMsg, setStatusMsg] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    const existing = getSavedFirebaseConfig();
    if (existing) {
      setConfigText(JSON.stringify(existing, null, 2));
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = () => {
    try {
      const parsed: FirebaseConfigType = JSON.parse(configText);
      if (!parsed.apiKey || !parsed.databaseURL) {
        setStatusMsg({ text: '錯誤：必須包含 apiKey 與 databaseURL', ok: false });
        return;
      }
      saveFirebaseConfig(parsed);
      setStatusMsg({ text: 'Firebase 設定已成功套用！即刻啟用雲端同步。', ok: true });
      setTimeout(() => {
        onConfigApplied();
        onClose();
      }, 1000);
    } catch (e) {
      setStatusMsg({ text: 'JSON 格式解析錯誤，請確認輸入有效物件。', ok: false });
    }
  };

  const handleClear = () => {
    localStorage.removeItem('ancient_cuisine_firebase_config');
    setConfigText('');
    setStatusMsg({ text: '已切換回「本機廣播/模擬模式」。', ok: true });
    setTimeout(() => {
      onConfigApplied();
      onClose();
    }, 800);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 font-serif">
      <div className="w-full max-w-lg bg-stone-900 border-2 border-amber-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col">
        {/* Modal 頂部標題 */}
        <div className="px-6 py-4 bg-stone-950 border-b border-amber-900/40 flex items-center justify-between">
          <div className="flex items-center gap-2 text-amber-200 font-bold">
            <Database className="w-5 h-5 text-amber-400" />
            <span>雲端資料庫（Firebase）連線配置</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-stone-400 hover:text-stone-100 hover:bg-stone-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 分頁切換 */}
        <div className="flex border-b border-stone-800 text-xs font-semibold">
          <button
            onClick={() => setActiveTab('config')}
            className={`flex-1 py-3 text-center border-b-2 transition ${
              activeTab === 'config'
                ? 'border-amber-500 text-amber-300 bg-amber-950/20'
                : 'border-transparent text-stone-400 hover:text-stone-200'
            }`}
          >
            配置設定（JSON）
          </button>
          <button
            onClick={() => setActiveTab('guide')}
            className={`flex-1 py-3 text-center border-b-2 transition ${
              activeTab === 'guide'
                ? 'border-amber-500 text-amber-300 bg-amber-950/20'
                : 'border-transparent text-stone-400 hover:text-stone-200'
            }`}
          >
            3 分鐘取得 Firebase 免費連線教學
          </button>
        </div>

        {/* 內容區塊 */}
        <div className="p-6 space-y-4 text-xs">
          {activeTab === 'config' ? (
            <>
              <p className="text-stone-300 leading-relaxed">
                若需讓全場 90 位同學以手機在校園外網直接連線，請貼入 Firebase 控制台提供的 <code className="text-amber-400">firebaseConfig</code> 物件（支援 Realtime Database）。
              </p>

              <textarea
                value={configText}
                onChange={(e) => setConfigText(e.target.value)}
                placeholder={`{\n  "apiKey": "AIzaSy...",\n  "authDomain": "your-app.firebaseapp.com",\n  "databaseURL": "https://your-app-default-rtdb.firebaseio.com",\n  "projectId": "your-app",\n  "storageBucket": "your-app.appspot.com",\n  "messagingSenderId": "123456789",\n  "appId": "1:123456..."\n}`}
                rows={9}
                className="w-full p-3 rounded-xl bg-stone-950 border border-stone-700 text-amber-100 font-mono text-[11px] focus:outline-none focus:border-amber-500"
              />

              {statusMsg && (
                <div className={`p-3 rounded-xl border text-xs ${
                  statusMsg.ok
                    ? 'bg-emerald-950/80 border-emerald-600 text-emerald-300'
                    : 'bg-red-950/80 border-red-600 text-red-300'
                }`}>
                  {statusMsg.text}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={handleClear}
                  className="px-4 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-300 border border-stone-700 transition"
                >
                  清除並切回本地模式
                </button>

                <button
                  type="button"
                  onClick={handleSave}
                  className="px-6 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-stone-950 font-bold transition flex items-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>儲存並啟用連線</span>
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3 text-stone-300 text-xs leading-relaxed max-h-72 overflow-y-auto pr-1">
              <div className="p-3 rounded-xl bg-stone-950 border border-stone-800 space-y-1.5">
                <div className="font-bold text-amber-300">步驟 1：建立專案</div>
                <p>前往 Firebase Console（firebase.google.com）登入 Google 帳號，點擊「新增專案」。</p>
              </div>

              <div className="p-3 rounded-xl bg-stone-950 border border-stone-800 space-y-1.5">
                <div className="font-bold text-amber-300">步驟 2：建立 Realtime Database</div>
                <p>點選左側選單「Build」→「Realtime Database」→「建立資料庫」。安全規則先選擇「測試模式（Test Mode）」或設定讀寫權限為 <code className="text-amber-400">".read": true, ".write": true</code>。</p>
              </div>

              <div className="p-3 rounded-xl bg-stone-950 border border-stone-800 space-y-1.5">
                <div className="font-bold text-amber-300">步驟 3：獲取配置設定</div>
                <p>在專案設定中新增 Web 應用程式（&lt;/&gt; 圖示），複製產生的 firebaseConfig 物件貼回左側欄位即完成。</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
