import React, { useState, useEffect } from 'react';
import { GameState } from './types/game';
import { HostView } from './components/HostView';
import { PlayerView } from './components/PlayerView';
import {
  createInitialState,
  subscribeToRoom,
  isFirebaseActive,
} from './services/gameSync';
import { Smartphone, Monitor } from 'lucide-react';

export const App: React.FC = () => {
  const [mode, setMode] = useState<'host' | 'player'>('host');
  const [roomCode, setRoomCode] = useState<string>('SONG-88');
  const [gameState, setGameState] = useState<GameState>(createInitialState('SONG-88'));
  const [isFirebase] = useState<boolean>(isFirebaseActive());

  // 僅在本機開發環境顯示右下角主控／手機切換鈕，防止正式展演時觀眾誤觸進入大螢幕主控端
  const isLocalDev =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  // 解析 URL 參數
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const modeParam = params.get('mode');
    const roomParam = params.get('room');

    if (roomParam) {
      setRoomCode(roomParam.toUpperCase());
    }

    if (modeParam === 'player') {
      setMode('player');
    } else {
      setMode('host');
    }
  }, []);

  // 監聽房間狀態（依角色啟用對應之免長連線 REST 輪詢策略）
  useEffect(() => {
    const unsubscribe = subscribeToRoom(
      roomCode,
      (updatedState) => {
        setGameState(updatedState);
      },
      mode
    );

    return () => unsubscribe();
  }, [roomCode, mode]);

  return (
    <div className="relative min-h-screen bg-xuan-bg text-xuan-ink selection:bg-xuan-cinnabar selection:text-xuan-paper">
      {mode === 'host' ? (
        <HostView state={gameState} isFirebase={isFirebase} />
      ) : (
        <PlayerView state={gameState} roomCode={roomCode} />
      )}

      {/* 本機單機排練專用切換鈕（正式部署於 GitHub Pages 時自動隱藏） */}
      {isLocalDev && (
        <div className="fixed bottom-3 right-3 z-40 flex items-center gap-1 p-1 rounded-full bg-xuan-paper/95 border border-xuan-border shadow-paper backdrop-blur-sm opacity-65 hover:opacity-100 transition">
          <button
            onClick={() => {
              setMode('host');
              const url = new URL(window.location.href);
              url.searchParams.set('mode', 'host');
              window.history.pushState({}, '', url.toString());
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              mode === 'host'
                ? 'bg-xuan-ink text-xuan-paper shadow-sm'
                : 'text-xuan-inkLight hover:text-xuan-ink'
            }`}
            title="切換至大螢幕主控端"
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>大螢幕端</span>
          </button>

          <button
            onClick={() => {
              setMode('player');
              const url = new URL(window.location.href);
              url.searchParams.set('mode', 'player');
              window.history.pushState({}, '', url.toString());
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              mode === 'player'
                ? 'bg-xuan-cinnabar text-xuan-paper shadow-sm'
                : 'text-xuan-inkLight hover:text-xuan-ink'
            }`}
            title="切換至手機作答端"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>手機端</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default App;
