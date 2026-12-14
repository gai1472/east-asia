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

  // 步驟 2 倒數計時器（每題 45 秒，本機每秒精準遞減，每 5 秒同步一次雲端秒數，時間到自動封盤）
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
      return (
        (reachedAt[a.id] || Number.MAX_SAFE_INTEGER) -
        (reachedAt[b.id] || Number.MAX_SAFE_INTEGER)
      );
    });
  }, [currentDish, voteCounts, reachedAt]);

  // 偵測第 N 名與第 N+1 名是否出現同票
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

  // 全場四道菜累計食神榜（先比累計命中數由高至低；同分再比四道菜累計作答總耗時由短至長）
  const leaderboard = useMemo(() => {
    const playersMap = state.players || {};
    const scoreRows = Object.values(playersMap).map((player) => {
      let totalHits = 0;
      let totalTimeSec = 0;
      let answeredDishes = 0;

      ANCIENT_RECIPES.forEach((dish) => {
        const sub = state.submissions?.[dish.id]?.[player.id];
        if (sub) {
          answeredDishes += 1;
          const correctIds = dish.ingredients
            .filter((i) => i.isCorrect)
            .map((i) => i.id);
          const hits = (sub.selectedIds || []).filter((id) =>
            correctIds.includes(id)
          ).length;
          totalHits += hits;
          totalTimeSec +=
            typeof sub.elapsedSeconds === 'number'
              ? sub.elapsedSeconds
              : dish.timeLimit;
        }
      });

      return {
        id: player.id,
        nickname: player.nickname,
        totalHits,
        totalTimeSec: Math.round(totalTimeSec * 100) / 100,
        answeredDishes,
      };
    });

    const sorted = scoreRows
      .filter((r) => r.answeredDishes > 0 || Object.keys(playersMap).length <= 12)
      .sort((a, b) => {
        if (b.totalHits !== a.totalHits) return b.totalHits - a.totalHits;
        if (a.answeredDishes === 0 && b.answeredDishes > 0) return 1;
        if (b.answeredDishes === 0 && a.answeredDishes > 0) return -1;
        return a.totalTimeSec - b.totalTimeSec;
      });

    // 標準競賽並列名次制（同分同秒並列相同名次，下一名跳號，例如 1, 1, 3）
    const ranked = sorted.map((row, i) => {
      let rank = i + 1;
      if (i > 0) {
        const prev = sorted[i - 1];
        if (
          row.totalHits === prev.totalHits &&
          row.totalTimeSec === prev.totalTimeSec &&
          row.answeredDishes === prev.answeredDishes
        ) {
          // 往前找到同組第一筆之索引 + 1
          let firstIdx = i - 1;
          while (
            firstIdx > 0 &&
            sorted[firstIdx - 1].totalHits === row.totalHits &&
            sorted[firstIdx - 1].totalTimeSec === row.totalTimeSec &&
            sorted[firstIdx - 1].answeredDishes === row.answeredDishes
          ) {
            firstIdx -= 1;
          }
          rank = firstIdx + 1;
        }
      }
      const sameAsPrev =
        i > 0 &&
        sorted[i - 1].totalHits === row.totalHits &&
        sorted[i - 1].totalTimeSec === row.totalTimeSec &&
        sorted[i - 1].answeredDishes === row.answeredDishes;
      const sameAsNext =
        i + 1 < sorted.length &&
        sorted[i + 1].totalHits === row.totalHits &&
        sorted[i + 1].totalTimeSec === row.totalTimeSec &&
        sorted[i + 1].answeredDishes === row.answeredDishes;

      return {
        ...row,
        rank,
        isTied: sameAsPrev || sameAsNext,
      };
    });

    return ranked.slice(0, 12);
  }, [state.players, state.submissions]);

  // ================= 主控操作函式 =================

  useEffect(() => {
    if (!showQrModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowQrModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showQrModal]);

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
          showToast(
            `盤面已滿 ${currentDish.requiredCount} 樣，請先點擊已入盤項目移出再改選`
          );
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

  const handleClearManualPlate = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      manualPlatedIds: [],
    }));
    showToast('已切換回「全場觀眾多數決」自動擺盤');
  };

  const handleStartBanquet = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'DISH_INTRO',
      currentDishIndex: 0,
      manualPlatedIds: [],
    }));
  };

  const handleStartSelecting = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'SELECTING',
      timerSeconds: currentDish.timeLimit || 45,
      isPaused: false,
      manualPlatedIds: [],
    }));
    showToast(`第 ${currentDish.order} 道開始選材（限時 45 秒）`);
  };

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
    showToast(`第 ${currentDish.order} 道已完成封盤存檔`);
  };

  const handleOpenAllLockedOverview = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'ALL_LOCKED_WAIT_VIDEO',
    }));
  };

  const handleRevealDish = (dishIdx: number) => {
    if (dishIdx < 0 || dishIdx >= ANCIENT_RECIPES.length) return;
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'REVEAL_ANSWERS',
      currentDishIndex: dishIdx,
    }));
  };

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

  const handleOpenLeaderboard = () => {
    updateRoomMetaAtomic(state.roomCode, (prev) => ({
      ...prev,
      stage: 'LEADERBOARD',
    }));
  };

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
      {/* 頂部宣紙墨韻導覽列：東亞食驗室 Logo 與大字標題 */}
      <header className="px-5 md:px-8 py-3 bg-xuan-paper/95 border-b border-xuan-border backdrop-blur-md flex flex-wrap items-center justify-between gap-3 shadow-sm sticky top-0 z-30">
        <div className="flex items-center gap-3.5">
          <img
            src="./images/logo.png"
            alt="東亞食驗室"
            className="w-12 h-12 object-contain shrink-0 drop-shadow-sm"
          />
          <div>
            <h1 className="text-xl md:text-2xl font-black tracking-[0.18em] text-xuan-ink leading-tight">
              東亞食驗室
            </h1>
            <p className="text-xs md:text-sm text-xuan-inkLight tracking-wider font-semibold">
              {state.stage === 'LOBBY'
                ? '百客雅集入席階段'
                : state.stage === 'ALL_LOCKED_WAIT_VIDEO'
                ? '四道佳饌全數封盤 · 靜候統一對答案'
                : state.stage === 'LEADERBOARD'
                ? '四道佳饌總結 · 食神金榜'
                : state.stage === 'REVEAL_ANSWERS'
                ? `第 ${currentDish.order} 道：${currentDish.name}（${currentDish.bookTitle}）`
                : `第 ${currentDish.order} 道 · 典籍盲選挑戰`}
            </p>
          </div>
        </div>

        {/* 中央四步驟流程進度條 */}
        {activeFlowStep > 0 && (
          <div className="hidden xl:flex items-center gap-2 px-4 py-1.5 rounded-full bg-xuan-bg border border-xuan-border text-sm">
            {[
              { step: 1, label: '一、閱讀原文' },
              { step: 2, label: '二、選食材擺盤' },
              { step: 3, label: '三、全數封盤' },
              { step: 4, label: '四、開盤對答案' },
            ].map((item, idx) => (
              <React.Fragment key={item.step}>
                <span
                  className={`px-3 py-0.5 rounded-full transition font-bold ${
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
        <div className="flex items-center gap-2.5 text-sm">
          <div
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-xuan-bg border border-xuan-border"
            title={
              isFirebase
                ? 'Firebase REST 免長連線模式（支援百人以上）'
                : '本機排練同步模式'
            }
          >
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                isFirebase ? 'bg-xuan-jade' : 'bg-xuan-gold'
              }`}
            />
            <Users className="w-4 h-4 text-xuan-inkLight" />
            <span className="font-bold text-xuan-ink font-mono text-base">
              {playerCount} 席
            </span>
          </div>

          <button
            onClick={() => setShowQrModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-xuan-paper hover:bg-xuan-bg text-xuan-ink hover:text-xuan-cinnabar border border-xuan-border transition font-bold cursor-pointer"
            title="隨時顯示入席 QR Code（中途掃碼可自動接續原本紀錄）"
          >
            <QrCode className="w-4 h-4 text-xuan-cinnabar" />
            <span>QR Code</span>
          </button>

          <button
            onClick={handleResetGame}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-xuan-paper hover:bg-xuan-bg text-xuan-inkLight hover:text-xuan-cinnabar border border-xuan-border transition font-bold cursor-pointer"
            title="清空狀態回到入席大廳"
          >
            <RefreshCw className="w-4 h-4" />
            <span>重置</span>
          </button>

          <button
            onClick={() => {
              if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(() => {});
              } else {
                document.exitFullscreen().catch(() => {});
              }
            }}
            className="p-2 rounded-lg bg-xuan-paper hover:bg-xuan-bg text-xuan-inkLight border border-xuan-border transition cursor-pointer"
            title="全螢幕顯示"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 浮動宣紙提示箋 */}
      {notice && (
        <div className="fixed top-20 right-6 z-50 bg-xuan-ink text-xuan-paper px-5 py-3 rounded-lg border border-xuan-gold shadow-paper text-sm font-bold tracking-wider animate-fade-in">
          {notice}
        </div>
      )}

      {/* 右上角 QR Code 彈出視窗 */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 bg-xuan-ink/55 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowQrModal(false)}
        >
          <div
            className="manuscript-frame p-6 md:p-8 rounded-xl max-w-md w-full text-center space-y-5 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowQrModal(false)}
              className="absolute top-3.5 right-3.5 p-2 rounded-lg bg-xuan-bg hover:bg-xuan-border/50 text-xuan-inkLight hover:text-xuan-ink transition cursor-pointer"
              title="關閉視窗（Esc）"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1.5">
              <span className="inline-block cinnabar-stamp px-3.5 py-0.5 text-sm rounded-sm">
                中途入席掃碼
              </span>
              <h3 className="text-2xl font-black tracking-[0.18em] text-xuan-ink pt-1">
                掃描 QR Code 歸席
              </h3>
              <p className="text-sm text-xuan-inkLight">
                若先前已入席，重新掃碼將自動恢復原本名號與作答紀錄
              </p>
            </div>

            <div className="p-3 bg-xuan-card rounded-xl border-2 border-xuan-borderDark shadow-card inline-block">
              {qrCodeDataUrl ? (
                <img
                  src={qrCodeDataUrl}
                  alt="入席 QR Code"
                  className="w-64 h-64 object-contain"
                />
              ) : (
                <div className="w-64 h-64 flex items-center justify-center text-xuan-inkMuted text-sm">
                  QR Code 載入中...
                </div>
              )}
            </div>

            <div className="text-base font-bold text-xuan-inkLight">
              目前全場已入席：
              <span className="font-mono text-xuan-cinnabar text-lg ml-1">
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
            <div className="lg:w-5/12 flex flex-col items-center justify-between text-center space-y-6 lg:border-r border-xuan-border/70 lg:pr-8">
              <div className="space-y-2">
                <div className="inline-block cinnabar-stamp px-3.5 py-0.5 text-sm rounded-sm">
                  全場手機掃碼入席
                </div>
                <h2 className="text-4xl md:text-5xl font-black tracking-[0.2em] text-xuan-ink pt-1">
                  百客赴宴
                </h2>
                <p className="text-sm md:text-base text-xuan-inkLight tracking-wider whitespace-nowrap">
                  請以手機相機掃描下方碼紋，自訂名號即可入席參與
                </p>
              </div>

              <div className="p-4 bg-xuan-card rounded-xl border-2 border-xuan-borderDark shadow-card">
                {qrCodeDataUrl ? (
                  <img
                    src={qrCodeDataUrl}
                    alt="手機掃碼入席"
                    className="w-64 h-64 md:w-72 md:h-72 object-contain"
                  />
                ) : (
                  <div className="w-64 h-64 flex items-center justify-center text-xuan-inkMuted text-sm">
                    QR Code 載入中...
                  </div>
                )}
              </div>

              <button
                onClick={handleStartBanquet}
                className="w-full py-4 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-xl tracking-[0.25em] shadow-stamp transition cursor-pointer active:scale-[0.99]"
              >
                全場就緒 · 啟卷開宴
              </button>
            </div>

            <div className="lg:w-7/12 flex flex-col justify-between space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-xuan-border">
                <div className="flex items-center gap-3">
                  <Scroll className="w-6 h-6 text-xuan-cinnabar" />
                  <h3 className="text-2xl font-black tracking-[0.15em] text-xuan-ink">
                    百味雅集 · 入席名冊
                  </h3>
                  <span className="px-3 py-0.5 rounded bg-xuan-bg border border-xuan-border text-sm font-mono font-bold text-xuan-cinnabar">
                    {playerCount} 人
                  </span>
                </div>
              </div>

              <div className="h-80 overflow-y-auto pr-1 flex flex-wrap gap-2.5 content-start bg-xuan-bg/50 p-4 rounded-lg border border-xuan-border/70">
                {Object.values(state.players || {}).map((p) => (
                  <div
                    key={p.id}
                    className="px-3.5 py-2 rounded bg-xuan-card border border-xuan-border text-xuan-ink text-sm md:text-base font-bold shadow-sm flex items-center gap-2 animate-fade-in"
                  >
                    <span className="w-2 h-2 rounded-full bg-xuan-cinnabar shrink-0" />
                    <span>{p.nickname}</span>
                  </div>
                ))}

                {playerCount === 0 && (
                  <div className="w-full h-full flex flex-col items-center justify-center text-xuan-inkMuted text-base space-y-2 py-20">
                    <Users className="w-8 h-8 opacity-50" />
                    <span className="tracking-widest">虛席以待，靜候第一位賓客入席</span>
                  </div>
                )}
              </div>

              {/* 四道菜快速入口（揭曉前隱藏菜名） */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                {ANCIENT_RECIPES.map((dish, i) => (
                  <button
                    key={dish.id}
                    onClick={() => handleGoToDish(i)}
                    className="p-3 rounded-lg bg-xuan-card hover:bg-xuan-bg border border-xuan-border text-center transition cursor-pointer"
                  >
                    <div className="text-xs text-xuan-cinnabar font-bold tracking-widest">
                      第 {dish.order} 道
                    </div>
                    <div className="text-base font-black text-xuan-ink mt-0.5">
                      典籍食譜 {dish.order}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ===================== STAGE 1: DISH_INTRO（僅呈現大字典籍原文，隱藏菜名與照片） ===================== */}
        {state.stage === 'DISH_INTRO' && (
          <div className="w-full max-w-6xl my-auto manuscript-frame p-6 md:p-10 rounded-xl space-y-6 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-xuan-border pb-4">
              <div className="flex items-center gap-3">
                <span className="cinnabar-stamp px-4 py-1 text-sm md:text-base rounded-sm">
                  第 {currentDish.order} 道 · 共 {ANCIENT_RECIPES.length} 道
                </span>
                <span className="text-base md:text-lg text-xuan-inkLight font-bold">
                  典籍原著全文
                </span>
              </div>
              <div className="text-sm md:text-base font-bold text-xuan-gold tracking-widest">
                請細讀原文，準備挑選 4 樣食材
              </div>
            </div>

            {/* 全寬放大版典籍原文（原文一字不改，大螢幕後排亦清晰可讀） */}
            <div className="p-6 md:p-8 rounded-xl bg-xuan-card border-2 border-xuan-border text-xuan-ink text-lg md:text-2xl leading-[2] whitespace-pre-line font-semibold tracking-wide shadow-inner">
              {currentDish.sourceStory}
            </div>

            <div className="p-4 rounded-lg bg-xuan-bg border-l-4 border-xuan-cinnabar text-sm md:text-base text-xuan-inkLight leading-relaxed font-semibold">
              由全場同學從 <strong>{currentDish.ingredients.length} 樣食材庫</strong>選擇{' '}
              <strong>{currentDish.requiredCount} 樣</strong>丟上盤子（限時{' '}
              <strong>{currentDish.timeLimit} 秒</strong>），待下段影片播放完畢後揭曉。
            </div>

            <div className="pt-1">
              <button
                onClick={handleStartSelecting}
                className="w-full py-4 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-xl tracking-[0.2em] shadow-stamp flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <span>進入選食材擺盤（45 秒）</span>
                <ChevronRight className="w-6 h-6" />
              </button>
            </div>
          </div>
        )}

        {/* ===================== STAGE 2: SELECTING（步驟 2：食材庫多選擺盤 — 隱藏菜名與答案） ===================== */}
        {state.stage === 'SELECTING' && (
          <div className="w-full max-w-6xl my-auto flex flex-col lg:flex-row items-stretch gap-6 animate-fade-in">
            {/* 左欄：青瓷大盤即時擺盤區 */}
            <div className="lg:w-5/12 manuscript-frame p-6 rounded-xl flex flex-col items-center justify-between space-y-4">
              <div className="w-full flex items-center justify-between border-b border-xuan-border pb-3">
                <div>
                  <span className="text-xs font-bold text-xuan-cinnabar tracking-[0.2em]">
                    步驟 2 · 現場選材
                  </span>
                  <h2 className="text-2xl md:text-3xl font-black text-xuan-ink tracking-wider">
                    第 {currentDish.order} 道
                  </h2>
                </div>

                {/* 45 秒倒數計時器與暫停控制 */}
                <div className="flex items-center gap-2.5">
                  <button
                    onClick={() =>
                      updateRoomMetaAtomic(state.roomCode, (prev) => ({
                        ...prev,
                        isPaused: !prev.isPaused,
                      }))
                    }
                    className="p-2.5 rounded-full bg-xuan-bg hover:bg-xuan-border/40 border border-xuan-border text-xuan-ink transition cursor-pointer"
                    title={state.isPaused ? '繼續倒數' : '暫停倒數'}
                  >
                    {state.isPaused ? (
                      <Play className="w-5 h-5" />
                    ) : (
                      <Pause className="w-5 h-5" />
                    )}
                  </button>
                  <div
                    className={`w-14 h-14 rounded-full border-2 flex items-center justify-center font-mono font-black text-2xl ${
                      state.timerSeconds <= 10
                        ? 'border-xuan-cinnabar text-xuan-cinnabar bg-xuan-cinnabar/10 animate-pulse'
                        : 'border-xuan-borderDark text-xuan-ink bg-xuan-card'
                    }`}
                  >
                    {state.timerSeconds}
                  </div>
                </div>
              </div>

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
                dishTitle={`第 ${currentDish.order} 道備料盤`}
              />

              {/* 盤面來源切換、同票提示與全場提交進度 */}
              <div className="w-full space-y-2.5 pt-2 border-t border-xuan-border">
                {tieInfo && (
                  <div className="p-3 rounded-lg bg-xuan-cinnabar/10 border border-xuan-cinnabar/50 text-xs md:text-sm text-xuan-cinnabar font-bold leading-relaxed">
                    同票提示：第 {currentDish.requiredCount} 名出現 {tieInfo.votes} 票同票（
                    {tieInfo.tiedNames.join('、')}），目前依「先達票數者」暫入盤；主持人可直接點擊右側已入盤項目移出並改選裁定。
                  </div>
                )}

                <div className="flex items-center justify-between text-sm">
                  <span className="text-xuan-inkLight font-bold">
                    盤面來源：
                    <span className="text-xuan-ink ml-1">
                      {state.manualPlatedIds.length > 0
                        ? '主持人手動擺盤'
                        : '全場手機票選前 ' + currentDish.requiredCount + ' 名'}
                    </span>
                  </span>
                  {state.manualPlatedIds.length > 0 && (
                    <button
                      onClick={handleClearManualPlate}
                      className="text-xs text-xuan-cinnabar hover:underline flex items-center gap-1 font-bold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>改回多數決</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between text-sm text-xuan-inkLight">
                  <span>全場手機已封盤人數</span>
                  <span className="font-mono font-bold text-xuan-ink text-base">
                    {totalSubmissions} / {Math.max(playerCount, 1)} 人
                  </span>
                </div>
                <div className="w-full h-2.5 bg-xuan-bg rounded-full overflow-hidden border border-xuan-border">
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

            {/* 右欄：放大字體之食材庫多選網格 */}
            <div className="lg:w-7/12 manuscript-frame p-6 rounded-xl flex flex-col justify-between space-y-5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-xuan-gold tracking-widest">
                    候選食材庫（點選任意食材可直接手動調整盤面）
                  </span>
                  <span className="text-sm font-mono font-bold text-xuan-cinnabar">
                    須選 {currentDish.requiredCount} 樣
                  </span>
                </div>
                <p className="text-xl md:text-2xl font-black text-xuan-ink leading-snug">
                  {currentDish.promptText}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                      className={`relative overflow-hidden p-3.5 rounded-lg border-2 text-left transition flex items-center justify-between gap-3 cursor-pointer ${
                        isOnPlate
                          ? 'bg-xuan-bg border-xuan-ink shadow-card'
                          : 'bg-xuan-card border-xuan-border hover:border-xuan-borderDark'
                      }`}
                    >
                      <div
                        className="absolute inset-y-0 left-0 bg-xuan-gold/12 transition-all duration-500 pointer-events-none"
                        style={{ width: `${pct}%` }}
                      />

                      <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                        <div className="w-12 h-12 rounded-full overflow-hidden border border-xuan-borderDark bg-xuan-bg shrink-0 relative flex items-center justify-center">
                          <span className="text-base font-bold text-xuan-inkLight">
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
                          <div className="font-black text-base md:text-lg text-xuan-ink leading-tight">
                            {ing.name}
                          </div>
                          <div className="text-xs md:text-sm font-mono text-xuan-inkMuted mt-0.5">
                            {votes} 票（{pct}%）
                          </div>
                        </div>
                      </div>

                      {isOnPlate && (
                        <span className="relative z-10 px-2.5 py-1 rounded bg-xuan-ink text-xuan-paper text-xs font-bold shrink-0 tracking-wider">
                          已入盤
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end pt-3 border-t border-xuan-border">
                <button
                  onClick={handleLockPlate}
                  className="w-full sm:w-auto px-8 py-3.5 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-base md:text-lg tracking-[0.18em] shadow-stamp flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <Lock className="w-5 h-5" />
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

        {/* ===================== STAGE 3: LOCKED_WAIT_VIDEO（單道菜封盤完成，隱藏菜名） ===================== */}
        {state.stage === 'LOCKED_WAIT_VIDEO' && (
          <div className="w-full max-w-5xl my-auto manuscript-frame p-6 md:p-10 rounded-xl flex flex-col lg:flex-row items-center gap-8 animate-fade-in">
            <div className="lg:w-1/2 flex flex-col items-center">
              <PlatingVisual
                platedIngredients={activePlatedIngredients}
                requiredCount={currentDish.requiredCount}
                mode="locked"
                dishTitle={`第 ${currentDish.order} 道`}
              />
            </div>

            <div className="lg:w-1/2 space-y-6">
              <div className="space-y-2">
                <span className="cinnabar-stamp px-3.5 py-1 text-sm rounded-sm">
                  第 {currentDish.order} 道已封盤
                </span>
                <h2 className="text-3xl md:text-4xl font-black tracking-[0.15em] text-xuan-ink pt-1">
                  第 {currentDish.order} 道盤面已封存
                </h2>
              </div>

              <div className="p-5 rounded-lg bg-xuan-card border border-xuan-border space-y-3">
                <div className="text-sm font-bold text-xuan-gold tracking-widest">
                  已封存之盤中食材組合：
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {activePlatedIngredients.map((ing) => (
                    <span
                      key={ing.id}
                      className="px-4 py-2 rounded bg-xuan-bg border border-xuan-borderDark text-base md:text-lg font-bold text-xuan-ink"
                    >
                      {ing.name}
                    </span>
                  ))}
                  {activePlatedIngredients.length === 0 && (
                    <span className="text-sm text-xuan-inkMuted">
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
                      className="w-full py-4 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-lg tracking-[0.18em] shadow-stamp flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <span>進入第 {state.currentDishIndex + 2} 道</span>
                      <ChevronRight className="w-6 h-6" />
                    </button>

                    <button
                      onClick={handleOpenAllLockedOverview}
                      className="w-full py-3 rounded-lg bg-xuan-bg hover:bg-xuan-border/40 text-xuan-inkLight border border-xuan-border font-bold text-sm tracking-wider transition cursor-pointer"
                    >
                      直接進入全部封盤總覽（提前結束選材）
                    </button>
                  </>
                ) : (
                  <button
                    onClick={handleOpenAllLockedOverview}
                    className="w-full py-4 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-lg tracking-[0.2em] shadow-stamp flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <span>四道佳饌全數封盤 · 檢視總覽</span>
                    <ChevronRight className="w-6 h-6" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===================== STAGE 3.5: ALL_LOCKED_WAIT_VIDEO（四道封盤總覽，隱藏菜名） ===================== */}
        {state.stage === 'ALL_LOCKED_WAIT_VIDEO' && (
          <div className="w-full max-w-6xl my-auto manuscript-frame p-6 md:p-10 rounded-xl space-y-6 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-xuan-border pb-4">
              <div className="space-y-1.5">
                <span className="cinnabar-stamp px-3.5 py-1 text-sm rounded-sm">
                  全部封盤完成 · 靜候下半段影片
                </span>
                <h2 className="text-3xl md:text-4xl font-black tracking-[0.18em] text-xuan-ink pt-1">
                  四道佳饌封盤總覽
                </h2>
              </div>
              <div className="text-sm md:text-base font-bold text-xuan-inkLight">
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
                    className="p-5 rounded-xl bg-xuan-card border border-xuan-border space-y-3 flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between border-b border-xuan-border/60 pb-2.5">
                      <h3 className="text-xl font-black text-xuan-ink">
                        第 {dish.order} 道
                      </h3>
                      <span className="cinnabar-stamp px-2.5 py-0.5 text-xs rounded-sm">
                        {platedList.length > 0 ? '已封盤' : '未選材'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {platedList.length > 0 ? (
                        platedList.map((ing) => (
                          <span
                            key={ing.id}
                            className="px-3.5 py-1.5 rounded bg-xuan-bg border border-xuan-borderDark text-sm md:text-base font-bold text-xuan-ink"
                          >
                            {ing.name}
                          </span>
                        ))
                      ) : (
                        <button
                          onClick={() => handleGoToDish(idx)}
                          className="text-sm text-xuan-cinnabar underline font-bold cursor-pointer"
                        >
                          點擊補選此道食材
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
                className="w-full py-4 rounded-lg bg-xuan-jade hover:bg-xuan-jadeDark text-xuan-paper font-black text-xl tracking-[0.22em] shadow-md flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Unlock className="w-6 h-6" />
                <span>影片播畢 · 統一開盤對答案（從第 1 道開始）</span>
              </button>
            </div>
          </div>
        )}

        {/* ===================== STAGE 4: REVEAL_ANSWERS（全寬放大版答案與文案解析，已移除左側大盤） ===================== */}
        {state.stage === 'REVEAL_ANSWERS' && (
          <div className="w-full max-w-6xl my-auto manuscript-frame p-6 md:p-10 rounded-xl space-y-6 animate-fade-in">
            {/* 頂部正式揭曉菜名與命中統計 */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-xuan-border pb-4">
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`px-3.5 py-1 text-sm rounded-sm ${
                    revealMetrics.isPlateSuccess ? 'jade-stamp' : 'cinnabar-stamp'
                  }`}
                >
                  {revealMetrics.isPlateSuccess ? '合乎古法' : '滋味有偏'}
                </span>
                <h2 className="text-3xl md:text-4xl font-black tracking-[0.15em] text-xuan-ink">
                  第 {currentDish.order} 道：【{currentDish.name}】
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-sm md:text-base font-bold">
                <div className="px-4 py-1.5 rounded bg-xuan-bg border border-xuan-border">
                  盤面命中：
                  <span className="font-mono text-xl text-xuan-jade ml-1">
                    {revealMetrics.hitCount} / {currentDish.requiredCount}
                  </span>
                </div>
                <div className="px-4 py-1.5 rounded bg-xuan-bg border border-xuan-border">
                  全場全中：
                  <span className="font-mono text-xl text-xuan-cinnabar ml-1">
                    {revealMetrics.perfectPlayers} 人
                  </span>
                  <span className="text-xuan-inkMuted text-sm ml-1.5">
                    （平均中 {revealMetrics.avgHits} 樣）
                  </span>
                </div>
              </div>
            </div>

            {/* 全寬放大版：原典正宗食材組合（4 樣正解 2×2 大卡） */}
            <div className="p-5 md:p-6 rounded-xl bg-xuan-card border border-xuan-border space-y-4">
              <div className="flex items-center gap-2 text-lg md:text-xl font-black text-xuan-jade tracking-wider">
                <CheckCircle2 className="w-6 h-6" />
                <span>原典正宗食材組合（{currentDish.bookTitle}）</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {currentDish.ingredients
                  .filter((i) => i.isCorrect)
                  .map((ing) => {
                    const wasPicked = activePlatedIds.includes(ing.id);
                    return (
                      <div
                        key={ing.id}
                        className={`p-4 rounded-xl border-2 flex items-start gap-4 ${
                          wasPicked
                            ? 'bg-xuan-jade/10 border-xuan-jade'
                            : 'bg-xuan-bg border-dashed border-xuan-cinnabar/60'
                        }`}
                      >
                        <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-xuan-borderDark bg-xuan-card shrink-0 relative flex items-center justify-center">
                          <span className="text-lg font-bold text-xuan-inkLight">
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
                        <div className="flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-black text-xl text-xuan-ink">
                              {ing.name}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded text-xs font-bold shrink-0 ${
                                wasPicked
                                  ? 'bg-xuan-jade text-xuan-paper'
                                  : 'bg-xuan-cinnabar/15 text-xuan-cinnabar'
                              }`}
                            >
                              {wasPicked ? '已命中入盤' : '遺珠漏選'}
                            </span>
                          </div>
                          <p className="text-sm md:text-base text-xuan-inkLight leading-relaxed">
                            {ing.note}
                          </p>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* 若步驟 2 盤中有誤選食材，獨立列出解析 */}
            {revealMetrics.wrongPlatedIngredients.length > 0 && (
              <div className="p-5 rounded-xl bg-xuan-cinnabar/5 border border-xuan-cinnabar/40 space-y-2.5">
                <div className="flex items-center gap-2 text-base font-black text-xuan-cinnabar tracking-wider">
                  <XCircle className="w-5 h-5" />
                  <span>步驟 2 盤中誤選食材解析</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {revealMetrics.wrongPlatedIngredients.map((ing) => (
                    <div
                      key={ing.id}
                      className="text-sm md:text-base text-xuan-inkLight leading-relaxed"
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

            {/* 全寬放大版：典籍正宗品貌實照 ＋ 文案解析 */}
            <div className="p-5 md:p-6 rounded-xl bg-xuan-card border border-xuan-border flex flex-col md:flex-row items-center gap-6">
              <div className="w-full md:w-60 h-60 rounded-xl overflow-hidden border-2 border-xuan-borderDark shrink-0 relative bg-xuan-bg shadow-card">
                <img
                  src={currentDish.finalDishPhoto}
                  alt={currentDish.name}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
                <div className="absolute bottom-2 left-2 px-3 py-1 rounded bg-xuan-ink/85 text-xuan-paper text-xs font-bold">
                  典籍正宗品貌
                </div>
              </div>

              <div className="space-y-3 flex-1">
                <div className="flex items-center gap-2 font-black text-xl text-xuan-ink">
                  <BookOpen className="w-5 h-5 text-xuan-gold" />
                  <span>文案解析與文化意涵</span>
                </div>
                <p className="text-base md:text-lg text-xuan-inkLight leading-relaxed whitespace-pre-line">
                  {currentDish.historicalFact}
                </p>
              </div>
            </div>

            {/* 底部推進控制列 */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-xuan-border">
              <div className="flex items-center gap-2">
                {ANCIENT_RECIPES.map((d, idx) => (
                  <button
                    key={d.id}
                    onClick={() => handleRevealDish(idx)}
                    className={`px-4 py-2 rounded text-sm font-bold border transition cursor-pointer ${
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
                    className="px-8 py-3.5 rounded-lg bg-xuan-jade hover:bg-xuan-jadeDark text-xuan-paper font-black text-base md:text-lg tracking-[0.18em] shadow-md flex items-center gap-2 transition cursor-pointer"
                  >
                    <span>
                      核對第 {state.currentDishIndex + 2} 道：【
                      {ANCIENT_RECIPES[state.currentDishIndex + 1].name}】
                    </span>
                    <ChevronRight className="w-6 h-6" />
                  </button>
                ) : (
                  <button
                    onClick={handleOpenLeaderboard}
                    className="px-8 py-3.5 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-base md:text-lg tracking-[0.2em] shadow-stamp flex items-center gap-2 transition cursor-pointer"
                  >
                    <Award className="w-6 h-6" />
                    <span>揭曉本場食神金榜</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===================== STAGE 5: LEADERBOARD（四道菜總結 · 本場食神金榜，同分比累計作答總秒數） ===================== */}
        {state.stage === 'LEADERBOARD' && (
          <div className="w-full max-w-5xl my-auto manuscript-frame p-8 md:p-10 rounded-xl space-y-6 animate-fade-in text-center">
            <div className="space-y-2 border-b border-xuan-border pb-5">
              <div className="inline-block cinnabar-stamp px-4 py-1 text-sm rounded-sm">
                四道名饌 · 圓滿收官
              </div>
              <h2 className="text-4xl md:text-5xl font-black tracking-[0.25em] text-xuan-ink pt-1">
                本場食神金榜
              </h2>
              <p className="text-sm md:text-base text-xuan-inkLight">
                依累計命中正宗食材數排序；同分者以四道菜累計總作答耗時（精確至 0.01 秒）較短者勝出，同分同秒則並列名次
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-left">
              {leaderboard.map((row) => (
                <div
                  key={row.id}
                  className={`p-4 rounded-xl border-2 flex items-center justify-between gap-3 ${
                    row.rank <= 3
                      ? 'bg-xuan-bg border-xuan-gold shadow-sm'
                      : 'bg-xuan-card border-xuan-border'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-full flex items-center justify-center font-mono font-black text-base shrink-0 ${
                        row.rank === 1
                          ? 'bg-xuan-cinnabar text-xuan-paper'
                          : row.rank === 2
                          ? 'bg-xuan-gold text-xuan-paper'
                          : row.rank === 3
                          ? 'bg-xuan-jade text-xuan-paper'
                          : 'bg-xuan-bg text-xuan-inkLight border border-xuan-border'
                      }`}
                    >
                      {row.rank}
                    </span>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-black text-lg text-xuan-ink truncate">
                        {row.nickname}
                      </span>
                      {row.isTied && (
                        <span className="px-2 py-0.5 rounded bg-xuan-gold/15 border border-xuan-gold/50 text-xuan-gold text-xs font-bold shrink-0">
                          並列
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-base font-mono font-black text-xuan-jade">
                      命中 {row.totalHits} 樣
                    </div>
                    <div className="text-xs font-mono font-bold text-xuan-inkMuted">
                      總耗時 {row.totalTimeSec.toFixed(2)} 秒
                    </div>
                  </div>
                </div>
              ))}
              {leaderboard.length === 0 && (
                <div className="col-span-2 py-12 text-xuan-inkMuted text-base">
                  尚無觀眾作答紀錄
                </div>
              )}
            </div>

            <div className="pt-4">
              <button
                onClick={handleResetGame}
                className="px-8 py-4 rounded-lg bg-xuan-ink hover:bg-xuan-inkLight text-xuan-paper font-bold text-base tracking-[0.2em] transition cursor-pointer"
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
