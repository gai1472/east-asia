import React, { useState, useEffect, useRef, useMemo } from 'react';
import QRCode from 'qrcode';
import confetti from 'canvas-confetti';
import { GameState, Dish, PantryIngredient, PlayerSubmission } from '../types/game';
import { ANCIENT_RECIPES } from '../data/recipes';
import { PlatingVisual } from './PlatingVisual';
import {
  updateRoomMetaAtomic,
  pushFullRoomState,
  getLatestRoomState,
  createInitialState,
} from '../services/gameSync';
import {
  Users,
  Maximize2,
  RefreshCw,
  BookOpen,
  CheckCircle2,
  XCircle,
  ChevronRight,
  Scroll,
  Lock,
  Unlock,
  Pause,
  Play,
  Award,
  RotateCcw,
  QrCode,
  X,
} from 'lucide-react';

interface HostViewProps {
  state: GameState;
  isFirebase: boolean;
}

export const HostView: React.FC<HostViewProps> = ({ state, isFirebase }) => {
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [showQrModal, setShowQrModal] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const currentDish: Dish =
    ANCIENT_RECIPES[state.currentDishIndex] || ANCIENT_RECIPES[0];
  const hasNextDish = state.currentDishIndex + 1 < ANCIENT_RECIPES.length;

  const showToast = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2600);
  };

  // 產生宣紙墨韻風格 QR Code
  useEffect(() => {
    const playUrl = `${window.location.origin}${window.location.pathname}?mode=player&room=${state.roomCode}`;
    QRCode.toDataURL(playUrl, {
      width: 360,
      margin: 1,
      color: {
        dark: '#1F1A17',
        light: '#FAF6EE',
      },
    })
      .then(setQrCodeDataUrl)
      .catch(console.error);
  }, [state.roomCode]);

  // 步驟 2 倒數計時器（本機每秒精準遞減，每 5 秒同步一次雲端秒數，時間到自動封盤）
  useEffect(() => {
    if (state.stage === 'SELECTING' && !state.isPaused && state.timerSeconds > 0) {
      timerRef.current = window.setTimeout(() => {
        const nextSec = Math.max(0, state.timerSeconds - 1);
        const shouldSyncCloud = nextSec % 5 === 0 || nextSec <= 5;
        updateRoomMetaAtomic(
          state.roomCode,
          (prev) => {
            if (prev.stage !== 'SELECTING' || prev.isPaused) return prev;
            return {
              ...prev,
              timerSeconds: Math.max(0, prev.timerSeconds - 1),
            };
          },
          shouldSyncCloud
        );
      }, 1000);
    } else if (state.stage === 'SELECTING' && state.timerSeconds === 0) {
      handleLockPlate();
    }
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [state.stage, state.isPaused, state.timerSeconds, state.roomCode]);

  // 統計本道菜所有觀眾的提交與各食材得票數
  const dishSubmissions: Record<string, PlayerSubmission> =
    state.submissions?.[currentDish.id] || {};
  const submissionList = Object.values(dishSubmissions);
  const totalSubmissions = submissionList.length;
  const playerCount = Object.keys(state.players || {}).length;

  // 統計得票數與「達到目前票數的時間戳」（供同票時依先達票數者優先排序）
  const { voteCounts, reachedAt } = useMemo(() => {
    const counts: Record<string, number> = {};
    const timestamps: Record<string, number> = {};
    currentDish.ingredients.forEach((ing) => {
      counts[ing.id] = 0;
      timestamps[ing.id] = Number.MAX_SAFE_INTEGER;
    });

    // 依提交時間由早到晚處理，確保先達到該票數之食材擁有較早的時間戳
    const sortedSubs = [...submissionList].sort(
      (a, b) => (a.submittedAt || 0) - (b.submittedAt || 0)
    );
    sortedSubs.forEach((sub) => {
      (sub.selectedIds || []).forEach((id) => {
        if (counts[id] !== undefined) {
          counts[id] += 1;
          timestamps[id] = sub.submittedAt || Date.now();
        }
      });
    });
    return { voteCounts: counts, reachedAt: timestamps };
  }, [currentDish, submissionList]);

  // 依票數由高至低排序；同票時依「先達該票數者優先」排序
  const rankedIngredients = useMemo(() => {
    return [...currentDish.ingredients].sort((a, b) => {
      const diff = (voteCounts[b.id] || 0) - (voteCounts[a.id] || 0);
      if (diff !== 0) return diff;
      return (reachedAt[a.id] || Number.MAX_SAFE_INTEGER) - (reachedAt[b.id] || Number.MAX_SAFE_INTEGER);
    });
  }, [currentDish, voteCounts, reachedAt]);

  // 偵測第 N 名與第 N+1 名是否出現同票（僅於自動多數決且有投票時觸發）
  const tieInfo = useMemo(() => {
    if (
      state.stage !== 'SELECTING' ||
      (state.manualPlatedIds && state.manualPlatedIds.length > 0) ||
      totalSubmissions === 0
    ) {
      return null;
    }
    const cutoffIdx = currentDish.requiredCount - 1;
    const cutoffItem = rankedIngredients[cutoffIdx];
    const nextItem = rankedIngredients[cutoffIdx + 1];
    if (!cutoffItem || !nextItem) return null;

    const cutoffVotes = voteCounts[cutoffItem.id] || 0;
    const nextVotes = voteCounts[nextItem.id] || 0;
    if (cutoffVotes > 0 && cutoffVotes === nextVotes) {
      const tiedNames = rankedIngredients
        .filter((ing) => (voteCounts[ing.id] || 0) === cutoffVotes)
        .map((ing) => ing.name);
      return {
        votes: cutoffVotes,
        tiedNames,
      };
    }
    return null;
  }, [
    state.stage,
    state.manualPlatedIds,
    totalSubmissions,
    currentDish.requiredCount,
    rankedIngredients,
    voteCounts,
  ]);

  // 決定目前大盤上呈現的食材（若主持人有手動點擊擺盤則優先，否則取全場得票最高前 N 樣）
  const activePlatedIds: string[] = useMemo(() => {
    if (
      (state.stage === 'LOCKED_WAIT_VIDEO' || state.stage === 'REVEAL_ANSWERS') &&
      state.lockedRecords?.[currentDish.id]
    ) {
      return state.lockedRecords[currentDish.id].platedIds;
    }
    if (state.manualPlatedIds && state.manualPlatedIds.length > 0) {
      return state.manualPlatedIds;
    }
    if (totalSubmissions === 0) return [];
    return rankedIngredients
      .filter((ing) => (voteCounts[ing.id] || 0) > 0)
      .slice(0, currentDish.requiredCount)
      .map((ing) => ing.id);
  }, [
    state.stage,
    state.lockedRecords,
    state.manualPlatedIds,
    currentDish,
    totalSubmissions,
    rankedIngredients,
    voteCounts,
  ]);

  const activePlatedIngredients: PantryIngredient[] = useMemo(() => {
    return activePlatedIds
      .map((id) => currentDish.ingredients.find((ing) => ing.id === id))
      .filter((item): item is PantryIngredient => Boolean(item));
  }, [activePlatedIds, currentDish]);

  // 計算步驟 4 對答案命中數
  const revealMetrics = useMemo(() => {
    const correctIds = currentDish.ingredients
      .filter((ing) => ing.isCorrect)
      .map((ing) => ing.id);
    const hitIds = activePlatedIds.filter((id) => correctIds.includes(id));
    const missedIngredients = currentDish.ingredients.filter(
      (ing) => ing.isCorrect && !activePlatedIds.includes(ing.id)
    );
    const wrongPlatedIngredients = activePlatedIngredients.filter(
      (ing) => !ing.isCorrect
    );
    const isPlateSuccess = hitIds.length >= Math.ceil(currentDish.requiredCount * 0.6);

    // 計算全場觀眾全中人數與平均命中數
    let perfectPlayers = 0;
    let totalHitsSum = 0;
    submissionList.forEach((sub) => {
      const hits = (sub.selectedIds || []).filter((id) =>
        correctIds.includes(id)
      ).length;
      totalHitsSum += hits;
      if (hits === currentDish.requiredCount) {
        perfectPlayers += 1;
      }
    });
    const avgHits =
      totalSubmissions > 0
        ? (totalHitsSum / totalSubmissions).toFixed(1)
        : '0.0';

    return {
      hitCount: hitIds.length,
      missedIngredients,
      wrongPlatedIngredients,
      isPlateSuccess,
      perfectPlayers,
      avgHits,
    };
  }, [
    currentDish,
    activePlatedIds,
    activePlatedIngredients,
    submissionList,
    totalSubmissions,
  ]);

  // 步驟 4 開盤命中達標時施放金色紙花
  useEffect(() => {
    if (state.stage === 'REVEAL_ANSWERS' && revealMetrics.isPlateSuccess) {
      confetti({
        particleCount: 95,
        spread: 75,
        origin: { y: 0.62 },
        colors: ['#A63429', '#295B46', '#9B7235', '#D5C5AA'],
      });
    }
  }, [state.stage, state.currentDishIndex]);

  // 全場四道菜累計食神榜計算
  const leaderboard = useMemo(() => {
    const playersMap = state.players || {};
    const scoreRows = Object.values(playersMap).map((player) => {
      let totalHits = 0;
      let totalPossible = 0;
      ANCIENT_RECIPES.forEach((dish) => {
        const sub = state.submissions?.[dish.id]?.[player.id];
        if (sub) {
          const correctIds = dish.ingredients
            .filter((i) => i.isCorrect)
            .map((i) => i.id);
          const hits = (sub.selectedIds || []).filter((id) =>
            correctIds.includes(id)
          ).length;
          totalHits += hits;
          totalPossible += dish.requiredCount;
        }
      });
      return {
        id: player.id,
        nickname: player.nickname,
        totalHits,
        totalPossible,
      };
    });
    return scoreRows
      .sort((a, b) => b.totalHits - a.totalHits)
      .slice(0, 12);
  }, [state.players, state.submissions]);

  // ================= 主控操作函式 =================

  // 按下 Esc 鍵可快速關閉 QR Code 彈窗
  useEffect(() => {
    if (!showQrModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowQrModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showQrModal]);

  // 主持人直接於大螢幕手動點擊食材丟上盤子或替換（若原本為多數決狀態，先承接目前盤面再增刪，方便同票裁定）
  const handleToggleManualPlate = (ingredientId: string) => {
    if (state.stage !== 'SELECTING') return;
    updateRoomMetaAtomic(state.roomCode, (prev) => {
      const baseList =
        prev.manualPlatedIds && prev.manualPlatedIds.length > 0
          ? [...prev.manualPlatedIds]
          : [...activePlatedIds];
      const existsIdx = baseList.indexOf(ingredientId);
      if (existsIdx >= 0) {
        baseList.splice(existsIdx, 1);
      } else {
        if (baseList.length >= currentDish.requiredCount) {
          showToast(`盤面已滿 ${currentDish.requiredCount} 樣，請先點擊已入盤項目移出再改選`);
          return prev;
        }
        baseList.push(ingredientId);
      }
      return {
        ...prev,
        manualPlatedIds: baseList,
      };
    });
  };

  // 清除手動擺盤，恢復跟隨全場多數決
  const handleClearManualPlate = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      manualPlatedIds: [],
    }));
    showToast('已切換回「全場觀眾多數決」自動擺盤');
  };

  // 大廳開宴 -> 進入第一道菜典籍題解
  const handleStartBanquet = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'DISH_INTRO',
      currentDishIndex: 0,
      manualPlatedIds: [],
    }));
  };

  // 進入步驟 2：開始選食材擺盤（盲選不公佈答案）
  const handleStartSelecting = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'SELECTING',
      timerSeconds: currentDish.timeLimit || 60,
      isPaused: false,
      manualPlatedIds: [],
    }));
    showToast('開始選食材擺盤（暫不公佈答案）');
  };

  // 單道菜封盤存檔
  const handleLockPlate = () => {
    const finalPlated = [...activePlatedIds];
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'LOCKED_WAIT_VIDEO',
      isPaused: true,
      lockedRecords: {
        ...(prev.lockedRecords || {}),
        [currentDish.id]: {
          dishId: currentDish.id,
          platedIds: finalPlated,
          voteCounts: { ...voteCounts },
          totalSubmissions,
        },
      },
    }));
    showToast(`【${currentDish.name}】已完成封盤存檔`);
  };

  // 進入四道菜全部封盤總覽（等待下半段影片播畢統一對答案）
  const handleOpenAllLockedOverview = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'ALL_LOCKED_WAIT_VIDEO',
    }));
  };

  // 步驟 4：全部食譜統一開盤對答案（預設從第 1 道開始，並可自由切換各道菜對答案）
  const handleRevealDish = (dishIdx: number) => {
    if (dishIdx < 0 || dishIdx >= ANCIENT_RECIPES.length) return;
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'REVEAL_ANSWERS',
      currentDishIndex: dishIdx,
    }));
  };

  // 切換至指定菜餚進行選食材題解
  const handleGoToDish = (dishIdx: number) => {
    if (dishIdx < 0 || dishIdx >= ANCIENT_RECIPES.length) return;
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'DISH_INTRO',
      currentDishIndex: dishIdx,
      manualPlatedIds: [],
      isPaused: false,
    }));
  };

  // 進入最終食神榜
  const handleOpenLeaderboard = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'LEADERBOARD',
    }));
  };

  // 隨時重新開始整場活動（加上二次確認，避免展演中途誤觸清空資料）
  const handleResetGame = async () => {
    const confirmed = window.confirm(
      '確定要重置整場展演並清空所有入席名冊與作答紀錄嗎？'
    );
    if (!confirmed) return;

    const latest = getLatestRoomState(state.roomCode);
    const nextVersion = (latest.sessionVersion || 1) + 1;
    const fresh = {
      ...createInitialState(state.roomCode),
      sessionVersion: nextVersion,
    };
    await pushFullRoomState(state.roomCode, fresh);
    showToast('已重置整場展演並清空名冊');
  };

  // 當前對應活動步驟編號（1 至 4）
  const activeFlowStep =
    state.stage === 'DISH_INTRO'
      ? 1
      : state.stage === 'SELECTING' || state.stage === 'LOCKED_WAIT_VIDEO'
      ? 2
      : state.stage === 'ALL_LOCKED_WAIT_VIDEO'
      ? 3
      : state.stage === 'REVEAL_ANSWERS'
      ? 4
      : 0;

  return (
    <div className="min-h-screen flex flex-col font-serif text-xuan-ink">
      {/* 頂部宣紙墨韻導覽列 */}
      <header className="px-5 md:px-8 py-3 bg-xuan-paper/95 border-b border-xuan-border backdrop-blur-md flex flex-wrap items-center justify-between gap-3 shadow-sm sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded border-2 border-xuan-cinnabar bg-xuan-cinnabar/10 text-xuan-cinnabar flex items-center justify-center font-black text-base tracking-tighter">
            古宴
          </div>
          <div>
            <h1 className="text-base md:text-lg font-black tracking-[0.15em] text-xuan-ink">
              東亞飲食文化實踐 · 古食烹宴
            </h1>
            <p className="text-[11px] text-xuan-inkLight tracking-wider">
              {state.stage === 'LOBBY'
                ? '百客雅集入席階段'
                : state.stage === 'ALL_LOCKED_WAIT_VIDEO'
                ? '四道佳饌全數封盤 · 靜候統一對答案'
                : state.stage === 'LEADERBOARD'
                ? '四道佳饌總結 · 食神金榜'
                : `第 ${currentDish.order} 道：${currentDish.name}（${currentDish.bookTitle}）`}
            </p>
          </div>
        </div>

        {/* 中央四步驟流程進度條（入席後顯示） */}
        {activeFlowStep > 0 && (
          <div className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-xuan-bg border border-xuan-border text-xs">
            {[
              { step: 1, label: '一、影片上半' },
              { step: 2, label: '二、選食材擺盤' },
              { step: 3, label: '三、封盤播片' },
              { step: 4, label: '四、開盤對答案' },
            ].map((item, idx) => (
              <React.Fragment key={item.step}>
                <span
                  className={`px-2.5 py-0.5 rounded-full transition font-bold ${
                    activeFlowStep === item.step
                      ? 'bg-xuan-cinnabar text-xuan-paper'
                      : activeFlowStep > item.step
                      ? 'text-xuan-jade'
                      : 'text-xuan-inkMuted'
                  }`}
                >
                  {item.label}
                </span>
                {idx < 3 && <span className="text-xuan-borderDark">·</span>}
              </React.Fragment>
            ))}
          </div>
        )}

        {/* 右側狀態與全局主控鈕 */}
        <div className="flex items-center gap-2.5 text-xs">
          {/* 連線數與模式狀態 */}
          <div
            className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-xuan-bg border border-xuan-border"
            title={
              isFirebase
                ? 'Firebase REST 免長連線模式（支援百人以上）'
                : '本機排練同步模式'
            }
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isFirebase ? 'bg-xuan-jade' : 'bg-xuan-gold'
              }`}
            />
            <Users className="w-3.5 h-3.5 text-xuan-inkLight" />
            <span className="font-bold text-xuan-ink font-mono">
              {playerCount} 席
            </span>
          </div>

          {/* 隨時顯示入席 QR Code（供中途重新掃碼或遲到同學加入） */}
          <button
            onClick={() => setShowQrModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-xuan-paper hover:bg-xuan-bg text-xuan-ink hover:text-xuan-cinnabar border border-xuan-border transition font-bold cursor-pointer"
            title="隨時顯示入席 QR Code（中途掃碼可自動接續原本紀錄）"
          >
            <QrCode className="w-3.5 h-3.5 text-xuan-cinnabar" />
            <span>QR Code</span>
          </button>

          {/* 重新開始 */}
          <button
            onClick={handleResetGame}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-xuan-paper hover:bg-xuan-bg text-xuan-inkLight hover:text-xuan-cinnabar border border-xuan-border transition font-bold cursor-pointer"
            title="清空狀態回到入席大廳"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>重置</span>
          </button>

          {/* 全螢幕 */}
          <button
            onClick={() => {
              if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(() => {});
              } else {
                document.exitFullscreen().catch(() => {});
              }
            }}
            className="p-1.5 rounded-lg bg-xuan-paper hover:bg-xuan-bg text-xuan-inkLight border border-xuan-border transition cursor-pointer"
            title="全螢幕顯示"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 浮動宣紙提示箋 */}
      {notice && (
        <div className="fixed top-16 right-6 z-50 bg-xuan-ink text-xuan-paper px-5 py-2.5 rounded-lg border border-xuan-gold shadow-paper text-xs font-bold tracking-wider animate-fade-in">
          {notice}
        </div>
      )}

      {/* 右上角 QR Code 彈出視窗（活動中途隨時供同學重新掃碼入席） */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 bg-xuan-ink/55 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowQrModal(false)}
        >
          <div
            className="manuscript-frame p-6 md:p-8 rounded-xl max-w-sm w-full text-center space-y-5 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowQrModal(false)}
              className="absolute top-3.5 right-3.5 p-1.5 rounded-lg bg-xuan-bg hover:bg-xuan-border/50 text-xuan-inkLight hover:text-xuan-ink transition cursor-pointer"
              title="關閉視窗（Esc）"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1.5">
              <span className="inline-block cinnabar-stamp px-3 py-0.5 text-xs rounded-sm">
                中途入席掃碼
              </span>
              <h3 className="text-xl font-black tracking-[0.18em] text-xuan-ink pt-1">
                掃描 QR Code 歸席
              </h3>
              <p className="text-xs text-xuan-inkLight">
                若先前已入席，重新掃碼將自動恢復原本名號與作答紀錄
              </p>
            </div>

            <div className="p-3 bg-xuan-card rounded-xl border-2 border-xuan-borderDark shadow-card inline-block">
              {qrCodeDataUrl ? (
                <img
                  src={qrCodeDataUrl}
                  alt="入席 QR Code"
                  className="w-60 h-60 object-contain"
                />
              ) : (
                <div className="w-60 h-60 flex items-center justify-center text-xuan-inkMuted text-xs">
                  QR Code 載入中...
                </div>
              )}
            </div>

            <div className="text-xs font-bold text-xuan-inkLight">
              目前全場已入席：
              <span className="font-mono text-xuan-cinnabar text-sm ml-1">
                {playerCount} 席
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 主舞台內容區 */}
      <main className="flex-1 flex flex-col items-center justify-start p-4 md:p-6 lg:p-8">
        {/* ===================== STAGE 0: LOBBY（宣紙雅集入席大廳） ===================== */}
        {state.stage === 'LOBBY' && (
          <div className="w-full max-w-6xl my-auto manuscript-frame p-6 md:p-10 rounded-xl flex flex-col lg:flex-row gap-8 animate-fade-in">
            {/* 左欄：QR Code 與開宴鈕 */}
            <div className="lg:w-5/12 flex flex-col items-center justify-between text-center space-y-6 lg:border-r border-xuan-border/70 lg:pr-8">
              <div className="space-y-2">
                <div className="inline-block cinnabar-stamp px-3 py-0.5 text-xs rounded-sm">
                  全場手機掃碼入席
                </div>
                <h2 className="text-3xl md:text-4xl font-black tracking-[0.2em] text-xuan-ink pt-1">
                  百客赴宴
                </h2>
                <p className="text-xs text-xuan-inkLight tracking-wider">
                  請以手機相機掃描下方碼紋，自訂名號即可入席參與選材
                </p>
              </div>

              <div className="p-4 bg-xuan-card rounded-xl border-2 border-xuan-borderDark shadow-card">
                {qrCodeDataUrl ? (
                  <img
                    src={qrCodeDataUrl}
                    alt="手機掃碼入席"
                    className="w-60 h-60 md:w-64 md:h-64 object-contain"
                  />
                ) : (
                  <div className="w-60 h-60 flex items-center justify-center text-xuan-inkMuted text-xs">
                    QR Code 載入中...
                  </div>
                )}
              </div>

              <button
                onClick={handleStartBanquet}
                className="w-full py-4 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-lg tracking-[0.25em] shadow-stamp transition cursor-pointer active:scale-[0.99]"
              >
                全場就緒 · 啟卷開宴
              </button>
            </div>

            {/* 右欄：入席名冊牆與四道菜總覽 */}
            <div className="lg:w-7/12 flex flex-col justify-between space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-xuan-border">
                <div className="flex items-center gap-2.5">
                  <Scroll className="w-5 h-5 text-xuan-cinnabar" />
                  <h3 className="text-lg font-black tracking-[0.15em] text-xuan-ink">
                    百味雅集 · 入席名冊
                  </h3>
                  <span className="px-2.5 py-0.5 rounded bg-xuan-bg border border-xuan-border text-xs font-mono font-bold text-xuan-cinnabar">
                    {playerCount} 人
                  </span>
                </div>
              </div>

              {/* 席位名牌牆 */}
              <div className="h-80 overflow-y-auto pr-1 flex flex-wrap gap-2 content-start bg-xuan-bg/50 p-4 rounded-lg border border-xuan-border/70">
                {Object.values(state.players || {}).map((p) => (
                  <div
                    key={p.id}
                    className="px-3 py-1.5 rounded bg-xuan-card border border-xuan-border text-xuan-ink text-xs font-bold shadow-sm flex items-center gap-1.5 animate-fade-in"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-xuan-cinnabar shrink-0" />
                    <span>{p.nickname}</span>
                  </div>
                ))}

                {playerCount === 0 && (
                  <div className="w-full h-full flex flex-col items-center justify-center text-xuan-inkMuted text-sm space-y-2 py-20">
                    <Users className="w-7 h-7 opacity-50" />
                    <span className="tracking-widest">虛席以待，靜候第一位賓客入席</span>
                  </div>
                )}
              </div>

              {/* 本場四道菜快速索引 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {ANCIENT_RECIPES.map((dish, i) => (
                  <button
                    key={dish.id}
                    onClick={() => handleGoToDish(i)}
                    className="p-2.5 rounded-lg bg-xuan-card hover:bg-xuan-bg border border-xuan-border text-left transition cursor-pointer"
                  >
                    <div className="text-[10px] text-xuan-cinnabar font-bold tracking-widest">
                      第 {dish.order} 道
                    </div>
                    <div className="text-xs font-black text-xuan-ink truncate mt-0.5">
                      {dish.name}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ===================== STAGE 1: DISH_INTRO（步驟 1 銜接：菜譜典籍封面） ===================== */}
        {state.stage === 'DISH_INTRO' && (
          <div className="w-full max-w-6xl my-auto manuscript-frame p-6 md:p-8 rounded-xl space-y-5 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-xuan-border pb-3">
              <div className="flex items-center gap-3">
                <span className="cinnabar-stamp px-3 py-0.5 text-xs rounded-sm">
                  第 {currentDish.order} 道 · 共 {ANCIENT_RECIPES.length} 道
                </span>
                <span className="text-sm text-xuan-inkLight font-bold">
                  {currentDish.dynasty} · {currentDish.author}
                </span>
              </div>
              <div className="text-sm font-bold text-xuan-gold tracking-widest">
                {currentDish.bookTitle}
              </div>
            </div>

            <div className="flex flex-col md:flex-row items-start gap-6">
              <div className="w-full md:w-4/12 aspect-square rounded-lg overflow-hidden border-2 border-xuan-borderDark shadow-card relative bg-xuan-bg shrink-0">
                <img
                  src={currentDish.heroImage}
                  alt={currentDish.name}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
                <div className="absolute bottom-3 left-3 px-3 py-1 rounded bg-xuan-paper/90 border border-xuan-border text-xs font-bold text-xuan-ink">
                  {currentDish.name}
                </div>
              </div>

              <div className="w-full md:w-8/12 space-y-4">
                <div>
                  <h2 className="text-3xl md:text-4xl font-black tracking-[0.15em] text-xuan-ink">
                    {currentDish.name}
                  </h2>
                  <p className="text-xs text-xuan-cinnabar font-bold tracking-[0.2em] mt-1">
                    典籍原著全文
                  </p>
                </div>

                <div className="p-4 md:p-5 rounded-lg bg-xuan-card border border-xuan-border text-xuan-ink text-[13px] md:text-sm leading-relaxed whitespace-pre-line">
                  {currentDish.sourceStory}
                </div>

                <div className="p-3.5 rounded-lg bg-xuan-bg border-l-4 border-xuan-cinnabar text-xs md:text-sm text-xuan-inkLight leading-relaxed">
                  由全場同學從 <strong>{currentDish.ingredients.length} 樣食材庫</strong>選擇 <strong>{currentDish.requiredCount} 樣</strong>丟上盤子，待下段影片播放完畢後揭曉。
                </div>
              </div>
            </div>

            <div className="pt-1">
              <button
                onClick={handleStartSelecting}
                className="w-full py-3.5 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-base tracking-[0.2em] shadow-stamp flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <span>進入選食材擺盤</span>
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        {/* ===================== STAGE 2: SELECTING（步驟 2：食材庫多選擺盤 — 嚴格不公佈答案） ===================== */}
        {state.stage === 'SELECTING' && (
          <div className="w-full max-w-6xl my-auto flex flex-col lg:flex-row items-stretch gap-6 animate-fade-in">
            {/* 左欄：青瓷大盤即時擺盤區 */}
            <div className="lg:w-5/12 manuscript-frame p-6 rounded-xl flex flex-col items-center justify-between space-y-4">
              <div className="w-full flex items-center justify-between border-b border-xuan-border pb-3">
                <div>
                  <span className="text-[11px] font-bold text-xuan-cinnabar tracking-[0.2em]">
                    步驟 2 · 現場選材
                  </span>
                  <h2 className="text-xl font-black text-xuan-ink tracking-wider">
                    {currentDish.name}
                  </h2>
                </div>

                {/* 倒數計時器與暫停控制 */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      updateRoomMetaAtomic(state.roomCode, (prev) => ({
                        ...prev,
                        isPaused: !prev.isPaused,
                      }))
                    }
                    className="p-2 rounded-full bg-xuan-bg hover:bg-xuan-border/40 border border-xuan-border text-xuan-ink transition cursor-pointer"
                    title={state.isPaused ? '繼續倒數' : '暫停倒數'}
                  >
                    {state.isPaused ? (
                      <Play className="w-4 h-4" />
                    ) : (
                      <Pause className="w-4 h-4" />
                    )}
                  </button>
                  <div
                    className={`w-12 h-12 rounded-full border-2 flex items-center justify-center font-mono font-black text-lg ${
                      state.timerSeconds <= 10
                        ? 'border-xuan-cinnabar text-xuan-cinnabar bg-xuan-cinnabar/10 animate-pulse'
                        : 'border-xuan-borderDark text-xuan-ink bg-xuan-card'
                    }`}
                  >
                    {state.timerSeconds}
                  </div>
                </div>
              </div>

              {/* 青瓷大盤（mode="blind"，絕不呈現對錯） */}
              <PlatingVisual
                platedIngredients={activePlatedIngredients}
                requiredCount={currentDish.requiredCount}
                mode="blind"
                voteCounts={
                  state.manualPlatedIds.length > 0 ? undefined : voteCounts
                }
                onRemoveItem={
                  state.manualPlatedIds.length > 0
                    ? handleToggleManualPlate
                    : undefined
                }
                dishTitle={currentDish.name}
              />

              {/* 盤面來源切換、同票提示與全場提交進度 */}
              <div className="w-full space-y-2.5 pt-2 border-t border-xuan-border">
                {tieInfo && (
                  <div className="p-2.5 rounded-lg bg-xuan-cinnabar/10 border border-xuan-cinnabar/50 text-[11px] text-xuan-cinnabar font-bold leading-relaxed">
                    同票提示：第 {currentDish.requiredCount} 名出現 {tieInfo.votes} 票同票（{tieInfo.tiedNames.join('、')}），目前依「先達票數者」暫入盤；主持人可直接點擊右側已入盤項目移出並改選裁定。
                  </div>
                )}

                <div className="flex items-center justify-between text-xs">
                  <span className="text-xuan-inkLight font-bold">
                    盤面來源：
                    <span className="text-xuan-ink ml-1">
                      {state.manualPlatedIds.length > 0
                        ? '主持人手動擺盤（舉手／代表模式）'
                        : '全場手機票選前 ' + currentDish.requiredCount + ' 名'}
                    </span>
                  </span>
                  {state.manualPlatedIds.length > 0 && (
                    <button
                      onClick={handleClearManualPlate}
                      className="text-[11px] text-xuan-cinnabar hover:underline flex items-center gap-1 font-bold cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>改回多數決</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-xuan-inkLight">
                  <span>全場手機已封盤人數</span>
                  <span className="font-mono font-bold text-xuan-ink">
                    {totalSubmissions} / {Math.max(playerCount, 1)} 人
                  </span>
                </div>
                <div className="w-full h-2 bg-xuan-bg rounded-full overflow-hidden border border-xuan-border">
                  <div
                    className="h-full bg-xuan-gold transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (totalSubmissions / Math.max(playerCount, 1)) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 右欄：食材庫多選網格（支援點擊手動丟上盤子） */}
            <div className="lg:w-7/12 manuscript-frame p-6 rounded-xl flex flex-col justify-between space-y-5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-xuan-gold tracking-widest">
                    候選食材庫（點選任意食材可直接手動丟上大盤）
                  </span>
                  <span className="text-xs font-mono font-bold text-xuan-cinnabar">
                    須選 {currentDish.requiredCount} 樣
                  </span>
                </div>
                <p className="text-base md:text-lg font-black text-xuan-ink">
                  {currentDish.promptText}
                </p>
              </div>

              {/* 8 樣食材卡片網格（完全中性色調，絕無正誤提示） */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {currentDish.ingredients.map((ing) => {
                  const isOnPlate = activePlatedIds.includes(ing.id);
                  const votes = voteCounts[ing.id] || 0;
                  const pct =
                    totalSubmissions > 0
                      ? Math.round((votes / totalSubmissions) * 100)
                      : 0;

                  return (
                    <button
                      key={ing.id}
                      onClick={() => handleToggleManualPlate(ing.id)}
                      className={`relative overflow-hidden p-3 rounded-lg border-2 text-left transition flex items-center justify-between gap-3 cursor-pointer ${
                        isOnPlate
                          ? 'bg-xuan-bg border-xuan-ink shadow-card'
                          : 'bg-xuan-card border-xuan-border hover:border-xuan-borderDark'
                      }`}
                    >
                      {/* 得票熱度底紋（中性暖金） */}
                      <div
                        className="absolute inset-y-0 left-0 bg-xuan-gold/12 transition-all duration-500 pointer-events-none"
                        style={{ width: `${pct}%` }}
                      />

                      <div className="relative z-10 flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-full overflow-hidden border border-xuan-borderDark bg-xuan-bg shrink-0 relative flex items-center justify-center">
                          <span className="text-sm font-bold text-xuan-inkLight">
                            {ing.icon}
                          </span>
                          {ing.image && (
                            <img
                              src={ing.image}
                              alt={ing.name}
                              className="absolute inset-0 w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                (e.currentTarget as HTMLElement).style.display =
                                  'none';
                              }}
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-sm md:text-base text-xuan-ink truncate">
                            {ing.name}
                          </div>
                          <div className="text-[11px] font-mono text-xuan-inkMuted">
                            {votes} 票（{pct}%）
                          </div>
                        </div>
                      </div>

                      {isOnPlate && (
                        <span className="relative z-10 px-2 py-0.5 rounded bg-xuan-ink text-xuan-paper text-[10px] font-bold shrink-0 tracking-wider">
                          已入盤
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* 底部主控列 */}
              <div className="flex items-center justify-end pt-3 border-t border-xuan-border">
                <button
                  onClick={handleLockPlate}
                  className="w-full sm:w-auto px-8 py-3 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-sm md:text-base tracking-[0.18em] shadow-stamp flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>
                    {hasNextDish
                      ? '封盤存檔 · 準備下一道菜'
                      : '封盤存檔 · 完成全部選材'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ===================== STAGE 3: LOCKED_WAIT_VIDEO（單道菜封盤完成，接續下一道菜或進入全數封盤總覽） ===================== */}
        {state.stage === 'LOCKED_WAIT_VIDEO' && (
          <div className="w-full max-w-5xl my-auto manuscript-frame p-6 md:p-10 rounded-xl flex flex-col lg:flex-row items-center gap-8 animate-fade-in">
            <div className="lg:w-1/2 flex flex-col items-center">
              <PlatingVisual
                platedIngredients={activePlatedIngredients}
                requiredCount={currentDish.requiredCount}
                mode="locked"
                dishTitle={currentDish.name}
              />
            </div>

            <div className="lg:w-1/2 space-y-6">
              <div className="space-y-2">
                <span className="cinnabar-stamp px-3 py-0.5 text-xs rounded-sm">
                  第 {currentDish.order} 道已封盤
                </span>
                <h2 className="text-3xl font-black tracking-[0.15em] text-xuan-ink pt-1">
                  【{currentDish.name}】盤面已封存
                </h2>
              </div>

              {/* 已封盤食材清冊（不含對錯） */}
              <div className="p-4 rounded-lg bg-xuan-card border border-xuan-border space-y-2.5">
                <div className="text-xs font-bold text-xuan-gold tracking-widest">
                  已封存之盤中食材組合：
                </div>
                <div className="flex flex-wrap gap-2">
                  {activePlatedIngredients.map((ing) => (
                    <span
                      key={ing.id}
                      className="px-3 py-1.5 rounded bg-xuan-bg border border-xuan-borderDark text-sm font-bold text-xuan-ink"
                    >
                      {ing.name}
                    </span>
                  ))}
                  {activePlatedIngredients.length === 0 && (
                    <span className="text-xs text-xuan-inkMuted">
                      尚未選取食材入盤
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-3">
                {hasNextDish ? (
                  <>
                    <button
                      onClick={() => handleGoToDish(state.currentDishIndex + 1)}
                      className="w-full py-4 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-base tracking-[0.18em] shadow-stamp flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <span>
                        進入第 {state.currentDishIndex + 2} 道：【
                        {ANCIENT_RECIPES[state.currentDishIndex + 1].name}】
                      </span>
                      <ChevronRight className="w-5 h-5" />
                    </button>

                    <button
                      onClick={handleOpenAllLockedOverview}
                      className="w-full py-2.5 rounded-lg bg-xuan-bg hover:bg-xuan-border/40 text-xuan-inkLight border border-xuan-border font-bold text-xs tracking-wider transition cursor-pointer"
                    >
                      直接進入全部封盤總覽（提前結束選材）
                    </button>
                  </>
                ) : (
                  <button
                    onClick={handleOpenAllLockedOverview}
                    className="w-full py-4 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-base tracking-[0.2em] shadow-stamp flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <span>四道佳饌全數封盤 · 檢視總覽</span>
                    <ChevronRight className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===================== STAGE 3.5: ALL_LOCKED_WAIT_VIDEO（四道菜全數封盤總覽，待下半段影片播畢統一揭曉） ===================== */}
        {state.stage === 'ALL_LOCKED_WAIT_VIDEO' && (
          <div className="w-full max-w-6xl my-auto manuscript-frame p-6 md:p-10 rounded-xl space-y-6 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-xuan-border pb-4">
              <div className="space-y-1">
                <span className="cinnabar-stamp px-3 py-0.5 text-xs rounded-sm">
                  全部封盤完成 · 靜候下半段影片
                </span>
                <h2 className="text-2xl md:text-3xl font-black tracking-[0.18em] text-xuan-ink pt-1">
                  四道佳饌封盤總覽
                </h2>
              </div>
              <div className="text-xs font-bold text-xuan-inkLight">
                待全部食譜之下半段影片播畢，點擊下方按鈕統一開盤對答案
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {ANCIENT_RECIPES.map((dish, idx) => {
                const record = state.lockedRecords?.[dish.id];
                const platedList = (record?.platedIds || [])
                  .map((id) => dish.ingredients.find((i) => i.id === id))
                  .filter((x): x is PantryIngredient => Boolean(x));

                return (
                  <div
                    key={dish.id}
                    className="p-4 rounded-xl bg-xuan-card border border-xuan-border space-y-3 flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between border-b border-xuan-border/60 pb-2">
                      <div>
                        <span className="text-[11px] font-bold text-xuan-cinnabar tracking-widest">
                          第 {dish.order} 道 · {dish.bookTitle}
                        </span>
                        <h3 className="text-base font-black text-xuan-ink">
                          {dish.name}
                        </h3>
                      </div>
                      <span className="cinnabar-stamp px-2 py-0.5 text-[10px] rounded-sm">
                        {platedList.length > 0 ? '已封盤' : '未選材'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {platedList.length > 0 ? (
                        platedList.map((ing) => (
                          <span
                            key={ing.id}
                            className="px-2.5 py-1 rounded bg-xuan-bg border border-xuan-borderDark text-xs font-bold text-xuan-ink"
                          >
                            {ing.name}
                          </span>
                        ))
                      ) : (
                        <button
                          onClick={() => handleGoToDish(idx)}
                          className="text-xs text-xuan-cinnabar underline font-bold cursor-pointer"
                        >
                          點擊補選此道菜食材
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2">
              <button
                onClick={() => handleRevealDish(0)}
                className="w-full py-4 rounded-lg bg-xuan-jade hover:bg-xuan-jadeDark text-xuan-paper font-black text-lg tracking-[0.22em] shadow-md flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Unlock className="w-5 h-5" />
                <span>影片播畢 · 統一開盤對答案（從第 1 道開始）</span>
              </button>
            </div>
          </div>
        )}

        {/* ===================== STAGE 4: REVEAL_ANSWERS（步驟 4：現場活動 · 開盤對答案） ===================== */}
        {state.stage === 'REVEAL_ANSWERS' && (
          <div className="w-full max-w-6xl my-auto manuscript-frame p-6 md:p-8 rounded-xl space-y-6 animate-fade-in">
            {/* 頂部揭曉標題列 */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-xuan-border pb-4">
              <div className="flex items-center gap-3">
                <span
                  className={`px-3 py-1 text-xs rounded-sm ${
                    revealMetrics.isPlateSuccess ? 'jade-stamp' : 'cinnabar-stamp'
                  }`}
                >
                  {revealMetrics.isPlateSuccess ? '合乎古法' : '滋味有偏'}
                </span>
                <h2 className="text-2xl md:text-3xl font-black tracking-[0.15em] text-xuan-ink">
                  【{currentDish.name}】開盤對答案
                </h2>
              </div>

              <div className="flex items-center gap-4 text-xs font-bold">
                <div className="px-3 py-1.5 rounded bg-xuan-bg border border-xuan-border">
                  盤面命中：
                  <span className="font-mono text-base text-xuan-jade ml-1">
                    {revealMetrics.hitCount} / {currentDish.requiredCount}
                  </span>
                </div>
                <div className="px-3 py-1.5 rounded bg-xuan-bg border border-xuan-border">
                  全場全中：
                  <span className="font-mono text-base text-xuan-cinnabar ml-1">
                    {revealMetrics.perfectPlayers} 人
                  </span>
                  <span className="text-xuan-inkMuted ml-1.5">
                    （平均中 {revealMetrics.avgHits} 樣）
                  </span>
                </div>
              </div>
            </div>

            {/* 中央並排核對區：左為步驟 2 盤面蓋印，右為原典正解與成菜品貌 */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* 左 5 欄：步驟 2 封存之盤面逐項亮燈蓋印 */}
              <div className="lg:col-span-5 flex flex-col items-center bg-xuan-bg/50 p-4 rounded-xl border border-xuan-border">
                <div className="text-xs font-bold text-xuan-inkLight tracking-[0.2em] mb-1">
                  步驟 2 所選盤面核對結果
                </div>
                <PlatingVisual
                  platedIngredients={activePlatedIngredients}
                  requiredCount={currentDish.requiredCount}
                  mode="reveal"
                  voteCounts={
                    state.lockedRecords?.[currentDish.id]?.voteCounts || voteCounts
                  }
                />
              </div>

              {/* 右 7 欄：原典正解清單對照 ＋ 成菜實照 */}
              <div className="lg:col-span-7 space-y-4">
                {/* 原典正宗必備清單 */}
                <div className="p-4 rounded-xl bg-xuan-card border border-xuan-border space-y-3">
                  <div className="flex items-center gap-2 text-sm font-black text-xuan-jade tracking-wider">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>原典正宗食材組合（{currentDish.bookTitle}）</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {currentDish.ingredients
                      .filter((i) => i.isCorrect)
                      .map((ing) => {
                        const wasPicked = activePlatedIds.includes(ing.id);
                        return (
                          <div
                            key={ing.id}
                            className={`p-3 rounded-lg border text-xs space-y-1 ${
                              wasPicked
                                ? 'bg-xuan-jade/10 border-xuan-jade'
                                : 'bg-xuan-bg border-dashed border-xuan-cinnabar/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-black text-sm text-xuan-ink">
                                {ing.name}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  wasPicked
                                    ? 'bg-xuan-jade text-xuan-paper'
                                    : 'bg-xuan-cinnabar/15 text-xuan-cinnabar'
                                }`}
                              >
                                {wasPicked ? '已命中入盤' : '遺珠漏選'}
                              </span>
                            </div>
                            <p className="text-xuan-inkLight leading-relaxed">
                              {ing.note}
                            </p>
                          </div>
                        );
                      })}
                  </div>
                </div>

                {/* 若步驟 2 盤中有誤選相剋食材，獨立列出講評 */}
                {revealMetrics.wrongPlatedIngredients.length > 0 && (
                  <div className="p-4 rounded-xl bg-xuan-cinnabar/5 border border-xuan-cinnabar/40 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-black text-xuan-cinnabar tracking-wider">
                      <XCircle className="w-4 h-4" />
                      <span>步驟 2 盤中誤選之相剋食材解析</span>
                    </div>
                    <div className="space-y-1.5">
                      {revealMetrics.wrongPlatedIngredients.map((ing) => (
                        <div
                          key={ing.id}
                          className="text-xs text-xuan-inkLight leading-relaxed"
                        >
                          <strong className="text-xuan-cinnabar mr-1.5">
                            【{ing.name}】
                          </strong>
                          {ing.note}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 典籍正宗品貌與文化解析 */}
                <div className="p-4 rounded-xl bg-xuan-card border border-xuan-border flex flex-col sm:flex-row items-center gap-4">
                  <div className="w-full sm:w-36 h-36 rounded-lg overflow-hidden border border-xuan-borderDark shrink-0 relative bg-xuan-bg">
                    <img
                      src={currentDish.finalDishPhoto}
                      alt={currentDish.name}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.display = 'none';
                      }}
                    />
                    <div className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded bg-xuan-ink/85 text-xuan-paper text-[10px] font-bold">
                      典籍正宗品貌
                    </div>
                  </div>

                  <div className="space-y-2 text-xs leading-relaxed flex-1">
                    <div className="flex items-center gap-1.5 font-black text-sm text-xuan-ink">
                      <BookOpen className="w-4 h-4 text-xuan-gold" />
                      <span>文案解析</span>
                    </div>
                    <p className="text-xuan-inkLight whitespace-pre-line">
                      {currentDish.historicalFact}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* 底部推進控制列（統一對答案階段：依序或自由切換第 1 至 4 道對答案） */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-xuan-border">
              <div className="flex items-center gap-2">
                {ANCIENT_RECIPES.map((d, idx) => (
                  <button
                    key={d.id}
                    onClick={() => handleRevealDish(idx)}
                    className={`px-3 py-1.5 rounded text-xs font-bold border transition cursor-pointer ${
                      idx === state.currentDishIndex
                        ? 'bg-xuan-ink text-xuan-paper border-xuan-ink'
                        : 'bg-xuan-bg text-xuan-inkLight border-xuan-border hover:border-xuan-ink'
                    }`}
                  >
                    對第 {d.order} 道答案
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3">
                {hasNextDish ? (
                  <button
                    onClick={() => handleRevealDish(state.currentDishIndex + 1)}
                    className="px-7 py-3 rounded-lg bg-xuan-jade hover:bg-xuan-jadeDark text-xuan-paper font-black text-sm md:text-base tracking-[0.18em] shadow-md flex items-center gap-2 transition cursor-pointer"
                  >
                    <span>
                      核對第 {state.currentDishIndex + 2} 道：【
                      {ANCIENT_RECIPES[state.currentDishIndex + 1].name}】
                    </span>
                    <ChevronRight className="w-5 h-5" />
                  </button>
                ) : (
                  <button
                    onClick={handleOpenLeaderboard}
                    className="px-7 py-3 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-sm md:text-base tracking-[0.2em] shadow-stamp flex items-center gap-2 transition cursor-pointer"
                  >
                    <Award className="w-5 h-5" />
                    <span>揭曉本場食神金榜</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===================== STAGE 5: LEADERBOARD（四道菜總結 · 本場食神金榜） ===================== */}
        {state.stage === 'LEADERBOARD' && (
          <div className="w-full max-w-4xl my-auto manuscript-frame p-8 md:p-10 rounded-xl space-y-6 animate-fade-in text-center">
            <div className="space-y-2 border-b border-xuan-border pb-5">
              <div className="inline-block cinnabar-stamp px-4 py-1 text-xs rounded-sm">
                四道名饌 · 圓滿收官
              </div>
              <h2 className="text-3xl md:text-4xl font-black tracking-[0.25em] text-xuan-ink pt-1">
                本場食神金榜
              </h2>
              <p className="text-xs text-xuan-inkLight">
                依據四道古籍料理累計命中之正宗食材總數排序
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
              {leaderboard.map((row, idx) => (
                <div
                  key={row.id}
                  className={`p-3.5 rounded-lg border flex items-center justify-between ${
                    idx < 3
                      ? 'bg-xuan-bg border-xuan-gold shadow-sm'
                      : 'bg-xuan-card border-xuan-border'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center font-mono font-black text-xs ${
                        idx === 0
                          ? 'bg-xuan-cinnabar text-xuan-paper'
                          : idx === 1
                          ? 'bg-xuan-gold text-xuan-paper'
                          : idx === 2
                          ? 'bg-xuan-jade text-xuan-paper'
                          : 'bg-xuan-bg text-xuan-inkLight border border-xuan-border'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="font-black text-sm text-xuan-ink">
                      {row.nickname}
                    </span>
                  </div>
                  <div className="text-xs font-mono font-bold text-xuan-jade">
                    命中 {row.totalHits} 樣
                  </div>
                </div>
              ))}
              {leaderboard.length === 0 && (
                <div className="col-span-2 py-12 text-xuan-inkMuted text-sm">
                  尚無觀眾作答紀錄
                </div>
              )}
            </div>

            <div className="pt-4">
              <button
                onClick={handleResetGame}
                className="px-8 py-3.5 rounded-lg bg-xuan-ink hover:bg-xuan-inkLight text-xuan-paper font-bold text-sm tracking-[0.2em] transition cursor-pointer"
              >
                結束展演 · 重置回大廳
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
