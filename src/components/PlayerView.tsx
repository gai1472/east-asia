import React, { useState, useEffect, useMemo, useRef } from 'react';
import { GameState, Dish } from '../types/game';
import { ANCIENT_RECIPES } from '../data/recipes';
import {
  registerPlayerInRoom,
  submitPlateSelection,
  hasSyncedCloudMeta,
} from '../services/gameSync';
import {
  Check,
  Edit3,
  Clock,
  Lock,
  CheckCircle2,
  XCircle,
  BookOpen,
  Award,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface PlayerViewProps {
  state: GameState;
  roomCode: string;
}

const SESSION_PLAYER_ID_KEY = 'ancient_cuisine_v2_player_id';
const SESSION_PLAYER_NAME_KEY = 'ancient_cuisine_v2_player_name';
const SESSION_VERSION_KEY = 'ancient_cuisine_v2_session_version';
const SESSION_SUBMITTED_KEY = 'ancient_cuisine_v2_submitted_plates';
const SESSION_TIMES_KEY = 'ancient_cuisine_v2_submitted_times';

export const PlayerView: React.FC<PlayerViewProps> = ({ state, roomCode }) => {
  const [playerId, setPlayerId] = useState<string>('');
  const [nickname, setNickname] = useState<string>('');
  const [isJoined, setIsJoined] = useState<boolean>(false);
  const [isEditingName, setIsEditingName] = useState<boolean>(false);
  const [nameInput, setNameInput] = useState<string>('');

  // 本機暫存目前正在挑選中的食材 ID
  const [draftSelectedIds, setDraftSelectedIds] = useState<string[]>([]);
  // 已封盤送出之各道菜紀錄與作答秒數
  const [submittedPlates, setSubmittedPlates] = useState<Record<string, string[]>>({});
  const [submittedTimes, setSubmittedTimes] = useState<Record<string, number>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  // 選食材時可隨時展開／收合對照典籍原文
  const [showTextRef, setShowTextRef] = useState<boolean>(false);
  // 手機端平滑本機倒數
  const [displayTimer, setDisplayTimer] = useState<number>(state.timerSeconds || 45);
  // 記錄進入本道菜 SELECTING 的精確毫秒時間，用於計算作答耗時
  const selectingEnteredAtRef = useRef<number>(Date.now());

  const currentDish: Dish =
    ANCIENT_RECIPES[state.currentDishIndex] || ANCIENT_RECIPES[0];

  // 當雲端秒數與本機差異超過 3 秒或切換階段時自動校正
  useEffect(() => {
    if (state.stage === 'SELECTING') {
      setDisplayTimer((prev) =>
        Math.abs(prev - state.timerSeconds) > 3 ? state.timerSeconds : prev
      );
    }
  }, [state.timerSeconds, state.stage]);

  // 手機端每秒獨立平滑倒數 + 記錄開答起點時間
  useEffect(() => {
    if (state.stage !== 'SELECTING') return;
    selectingEnteredAtRef.current = Date.now();
    setDisplayTimer(state.timerSeconds);
    if (state.isPaused) return;
    const id = window.setInterval(() => {
      setDisplayTimer((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [state.stage, state.isPaused, currentDish.id]);

  // 初始化或偵測新一場次重置（localStorage 跨分頁滑掉完整保留）
  useEffect(() => {
    const savedVersionNum = Number(localStorage.getItem(SESSION_VERSION_KEY) || '0');
    const currentVersionNum = Number(state.sessionVersion || 1);
    const synced = hasSyncedCloudMeta(roomCode);

    if (synced && savedVersionNum === 0 && localStorage.getItem(SESSION_PLAYER_ID_KEY)) {
      localStorage.setItem(SESSION_VERSION_KEY, String(currentVersionNum));
    }

    if (synced && savedVersionNum > 0 && currentVersionNum > savedVersionNum) {
      localStorage.removeItem(SESSION_PLAYER_ID_KEY);
      localStorage.removeItem(SESSION_PLAYER_NAME_KEY);
      localStorage.removeItem(SESSION_SUBMITTED_KEY);
      localStorage.removeItem(SESSION_TIMES_KEY);
      localStorage.setItem(SESSION_VERSION_KEY, String(currentVersionNum));
      setPlayerId('');
      setNickname('');
      setIsJoined(false);
      setDraftSelectedIds([]);
      setSubmittedPlates({});
      setSubmittedTimes({});
      return;
    }

    const savedId = localStorage.getItem(SESSION_PLAYER_ID_KEY);
    const savedName = localStorage.getItem(SESSION_PLAYER_NAME_KEY);
    const savedPlatesRaw = localStorage.getItem(SESSION_SUBMITTED_KEY);
    const savedTimesRaw = localStorage.getItem(SESSION_TIMES_KEY);

    if (savedPlatesRaw) {
      try {
        setSubmittedPlates(JSON.parse(savedPlatesRaw));
      } catch {
        // ignore
      }
    }
    if (savedTimesRaw) {
      try {
        setSubmittedTimes(JSON.parse(savedTimesRaw));
      } catch {
        // ignore
      }
    }

    if (savedId && savedName && !isJoined) {
      setPlayerId(savedId);
      setNickname(savedName);
      setIsJoined(true);
    }
  }, [roomCode, state.sessionVersion]);

  // 切換至新菜餚時清空草稿選取並預設收合原文對照
  useEffect(() => {
    setDraftSelectedIds([]);
    setShowTextRef(false);
  }, [currentDish.id]);

  const myLockedSelection: string[] | undefined =
    submittedPlates[currentDish.id] ||
    state.submissions?.[currentDish.id]?.[playerId]?.selectedIds;

  const isPlateSubmitted = Boolean(myLockedSelection && myLockedSelection.length > 0);

  const handleJoinOrRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) return;

    const uid =
      playerId ||
      `guest_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    localStorage.setItem(SESSION_PLAYER_ID_KEY, uid);
    localStorage.setItem(SESSION_PLAYER_NAME_KEY, trimmed);
    localStorage.setItem(
      SESSION_VERSION_KEY,
      hasSyncedCloudMeta(roomCode) ? String(state.sessionVersion || 1) : '0'
    );

    setPlayerId(uid);
    setNickname(trimmed);
    setIsJoined(true);
    setIsEditingName(false);

    await registerPlayerInRoom(roomCode, {
      id: uid,
      nickname: trimmed,
      joinedAt: Date.now(),
      lastActive: Date.now(),
    });
  };

  const handleToggleIngredient = (id: string) => {
    if (state.stage !== 'SELECTING' || isPlateSubmitted) return;
    setDraftSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= currentDish.requiredCount) {
        return prev;
      }
      return [...prev, id];
    });
  };

  // 送出擺盤並記錄精準作答秒數（小數點後兩位，0.01 秒精度）
  const handleSubmitPlate = async () => {
    if (
      state.stage !== 'SELECTING' ||
      isPlateSubmitted ||
      draftSelectedIds.length !== currentDish.requiredCount ||
      isSubmitting
    ) {
      return;
    }

    setIsSubmitting(true);
    const elapsedRaw = (Date.now() - selectingEnteredAtRef.current) / 1000;
    const elapsedSeconds =
      Math.round(
        Math.min(currentDish.timeLimit, Math.max(0.01, elapsedRaw)) * 100
      ) / 100;

    const chosen = [...draftSelectedIds];
    const nextMap = {
      ...submittedPlates,
      [currentDish.id]: chosen,
    };
    const nextTimes = {
      ...submittedTimes,
      [currentDish.id]: elapsedSeconds,
    };
    setSubmittedPlates(nextMap);
    setSubmittedTimes(nextTimes);
    localStorage.setItem(SESSION_SUBMITTED_KEY, JSON.stringify(nextMap));
    localStorage.setItem(SESSION_TIMES_KEY, JSON.stringify(nextTimes));

    await submitPlateSelection(
      roomCode,
      currentDish.id,
      playerId,
      chosen,
      elapsedSeconds
    );
    setIsSubmitting(false);
  };

  const personalReveal = useMemo(() => {
    const picked = myLockedSelection || [];
    const correctIds = currentDish.ingredients
      .filter((i) => i.isCorrect)
      .map((i) => i.id);
    const hitCount = picked.filter((id) => correctIds.includes(id)).length;
    const missed = currentDish.ingredients.filter(
      (i) => i.isCorrect && !picked.includes(i.id)
    );
    return { picked, correctIds, hitCount, missed };
  }, [myLockedSelection, currentDish]);

  const cumulativeStats = useMemo(() => {
    let totalHits = 0;
    let totalTimeSec = 0;
    ANCIENT_RECIPES.forEach((dish) => {
      const picked =
        submittedPlates[dish.id] ||
        state.submissions?.[dish.id]?.[playerId]?.selectedIds ||
        [];
      if (picked.length > 0) {
        const correctIds = dish.ingredients
          .filter((i) => i.isCorrect)
          .map((i) => i.id);
        totalHits += picked.filter((id) => correctIds.includes(id)).length;
        const sec =
          submittedTimes[dish.id] ??
          state.submissions?.[dish.id]?.[playerId]?.elapsedSeconds ??
          dish.timeLimit;
        totalTimeSec += sec;
      }
    });
    return {
      totalHits,
      totalTimeSec: Math.round(totalTimeSec * 100) / 100,
    };
  }, [submittedPlates, submittedTimes, state.submissions, playerId]);

  // ===================== 未入席：東亞食驗室請帖 =====================
  if (!isJoined) {
    return (
      <div className="min-h-screen flex items-center justify-center p-5 font-serif">
        <form
          onSubmit={handleJoinOrRename}
          className="w-full max-w-sm manuscript-frame p-7 rounded-xl space-y-5 text-center animate-fade-in"
        >
          <div className="space-y-2">
            <img
              src="./images/logo.png"
              alt="東亞食驗室"
              className="w-28 h-28 mx-auto object-contain drop-shadow-sm"
            />
            <h1 className="text-3xl font-black tracking-[0.2em] text-xuan-ink">
              東亞食驗室
            </h1>
            <p className="text-base text-xuan-inkLight leading-relaxed">
              請題寫您的名號或姓名以領帖入席
            </p>
          </div>

          <div className="space-y-2 text-left">
            <label className="block text-base font-bold text-xuan-inkLight tracking-widest">
              賓客名號
            </label>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="例如：王小明"
              maxLength={14}
              required
              autoFocus
              className="w-full px-4 py-3.5 rounded-lg bg-xuan-card border-2 border-xuan-border focus:border-xuan-cinnabar focus:outline-none text-xuan-ink font-bold text-xl"
            />
          </div>

          <button
            type="submit"
            className="w-full py-4 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-xl tracking-[0.25em] shadow-stamp transition cursor-pointer"
          >
            領帖入席
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col max-w-md mx-auto font-serif pb-16">
      {/* 手機端頂部名牌列（揭曉前不顯示菜名） */}
      <header className="px-4 py-3 bg-xuan-paper/95 border-b border-xuan-border flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="./images/logo.png"
            alt="東亞食驗室"
            className="w-8 h-8 object-contain shrink-0"
          />
          {isEditingName ? (
            <form onSubmit={handleJoinOrRename} className="flex items-center gap-1.5">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                maxLength={14}
                className="w-28 px-2 py-1 text-sm rounded border border-xuan-borderDark bg-xuan-card font-bold"
                autoFocus
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-xuan-cinnabar text-xuan-paper text-xs font-bold"
              >
                儲存
              </button>
            </form>
          ) : (
            <button
              onClick={() => {
                setNameInput(nickname);
                setIsEditingName(true);
              }}
              className="flex items-center gap-1.5 text-lg font-black text-xuan-ink truncate"
            >
              <span className="truncate">{nickname}</span>
              <Edit3 className="w-4 h-4 text-xuan-inkMuted shrink-0" />
            </button>
          )}
        </div>

        <span className="text-sm font-bold px-3 py-1 rounded bg-xuan-bg border border-xuan-border text-xuan-inkLight shrink-0">
          {state.stage === 'LOBBY'
            ? '候宴入席中'
            : state.stage === 'REVEAL_ANSWERS'
            ? `第 ${currentDish.order} 道 · ${currentDish.name}`
            : `第 ${currentDish.order} 道`}
        </span>
      </header>

      <main className="flex-1 p-4 flex flex-col justify-center space-y-4">
        {/* ===================== 待機階段：大廳 ===================== */}
        {state.stage === 'LOBBY' && (
          <div className="manuscript-frame p-7 rounded-xl text-center space-y-5 animate-fade-in">
            <img
              src="./images/logo.png"
              alt="東亞食驗室"
              className="w-20 h-20 mx-auto object-contain"
            />
            <div className="space-y-2">
              <div className="inline-block cinnabar-stamp px-4 py-1 text-sm rounded-sm">
                入席成功
              </div>
              <h2 className="text-2xl font-black tracking-[0.15em] text-xuan-ink pt-1">
                請專注大螢幕 · 靜候開宴
              </h2>
            </div>
          </div>
        )}

        {/* ===================== 步驟 1：DISH_INTRO（手機端同步呈現典籍原文，無菜名無照片） ===================== */}
        {state.stage === 'DISH_INTRO' && (
          <div className="manuscript-frame p-5 rounded-xl space-y-4 animate-fade-in">
            <div className="flex items-center justify-between border-b border-xuan-border pb-3">
              <span className="cinnabar-stamp px-3 py-1 text-sm rounded-sm">
                第 {currentDish.order} 道
              </span>
              <span className="text-base font-black text-xuan-ink flex items-center gap-1.5">
                <BookOpen className="w-5 h-5 text-xuan-cinnabar" />
                <span>典籍原著全文</span>
              </span>
            </div>

            <div className="p-4 rounded-lg bg-xuan-card border border-xuan-border text-xuan-ink text-lg leading-loose whitespace-pre-line font-semibold">
              {currentDish.sourceStory}
            </div>
          </div>
        )}

        {/* ===================== 步驟 2：SELECTING（手機端可展開原文對照＋大字選材） ===================== */}
        {state.stage === 'SELECTING' && (
          <div className="space-y-4 animate-fade-in">
            <div className="manuscript-frame p-4 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-base font-bold text-xuan-cinnabar tracking-widest">
                  步驟 2 · 第 {currentDish.order} 道選材
                </span>
                <div className="flex items-center gap-1.5 text-lg font-mono font-black text-xuan-ink">
                  <Clock className="w-5 h-5 text-xuan-cinnabar" />
                  <span>{displayTimer} 秒</span>
                </div>
              </div>
              <h2 className="text-xl font-black text-xuan-ink leading-snug">
                請選出 {currentDish.requiredCount} 樣食材放入盤中
              </h2>
              <div className="flex items-center justify-between text-base text-xuan-inkLight pt-0.5">
                <span>
                  目前進度：
                  <strong className="font-mono text-xuan-cinnabar text-lg ml-1">
                    {isPlateSubmitted
                      ? currentDish.requiredCount
                      : draftSelectedIds.length}{' '}
                    / {currentDish.requiredCount}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setShowTextRef(!showTextRef)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-xuan-bg border border-xuan-borderDark text-sm font-bold text-xuan-ink cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-xuan-cinnabar" />
                  <span>{showTextRef ? '收合原文' : '對照原文'}</span>
                  {showTextRef ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* 可展開之典籍原文對照卡 */}
              {showTextRef && (
                <div className="mt-2 p-4 rounded-lg bg-xuan-card border border-xuan-border text-xuan-ink text-base leading-relaxed whitespace-pre-line font-semibold max-h-64 overflow-y-auto animate-fade-in">
                  {currentDish.sourceStory}
                </div>
              )}
            </div>

            {isPlateSubmitted ? (
              <div className="manuscript-frame p-6 rounded-xl text-center space-y-4 animate-fade-in">
                <div className="inline-block cinnabar-stamp px-5 py-1.5 text-2xl rounded-sm animate-stamp-drop">
                  已封盤送出
                </div>
                {submittedTimes[currentDish.id] && (
                  <div className="text-base font-mono font-bold text-xuan-gold">
                    本題作答耗時：{submittedTimes[currentDish.id].toFixed(2)} 秒
                  </div>
                )}
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {(myLockedSelection || []).map((id) => {
                    const ing = currentDish.ingredients.find((i) => i.id === id);
                    return ing ? (
                      <span
                        key={id}
                        className="px-4 py-2 rounded bg-xuan-bg border border-xuan-borderDark text-base font-bold text-xuan-ink"
                      >
                        {ing.name}
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  {currentDish.ingredients.map((ing) => {
                    const isSelected = draftSelectedIds.includes(ing.id);
                    const isFull =
                      !isSelected &&
                      draftSelectedIds.length >= currentDish.requiredCount;

                    return (
                      <button
                        key={ing.id}
                        type="button"
                        disabled={isFull}
                        onClick={() => handleToggleIngredient(ing.id)}
                        className={`p-3.5 rounded-xl border-2 text-left transition flex flex-col items-center text-center gap-2.5 relative ${
                          isSelected
                            ? 'bg-xuan-paper border-xuan-cinnabar shadow-card'
                            : isFull
                            ? 'bg-xuan-bg/60 border-xuan-border/50 opacity-50'
                            : 'bg-xuan-card border-xuan-border active:scale-95'
                        }`}
                      >
                        {isSelected && (
                          <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-xuan-cinnabar text-xuan-paper flex items-center justify-center shadow-sm">
                            <Check className="w-4 h-4" />
                          </div>
                        )}

                        <div className="w-16 h-16 rounded-full overflow-hidden border border-xuan-borderDark bg-xuan-bg relative flex items-center justify-center">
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

                        <span className="text-base font-black text-xuan-ink leading-snug">
                          {ing.name}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={
                    draftSelectedIds.length !== currentDish.requiredCount ||
                    isSubmitting
                  }
                  onClick={handleSubmitPlate}
                  className={`w-full py-4 rounded-xl font-black text-xl tracking-[0.2em] transition flex items-center justify-center gap-2 ${
                    draftSelectedIds.length === currentDish.requiredCount
                      ? 'bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper shadow-stamp'
                      : 'bg-xuan-border/60 text-xuan-inkMuted cursor-not-allowed'
                  }`}
                >
                  <Lock className="w-5 h-5" />
                  <span>
                    {draftSelectedIds.length === currentDish.requiredCount
                      ? '確認擺盤 · 封盤送出'
                      : `尚須挑選 ${
                          currentDish.requiredCount - draftSelectedIds.length
                        } 樣食材`}
                  </span>
                </button>
              </>
            )}
          </div>
        )}

        {/* ===================== 步驟 3：封盤待機（隱藏菜名） ===================== */}
        {(state.stage === 'LOCKED_WAIT_VIDEO' ||
          state.stage === 'ALL_LOCKED_WAIT_VIDEO') && (
          <div className="manuscript-frame p-6 rounded-xl text-center space-y-5 animate-fade-in">
            <div className="inline-block cinnabar-stamp px-5 py-1.5 text-xl rounded-sm">
              {state.stage === 'ALL_LOCKED_WAIT_VIDEO'
                ? '四道佳饌全數封盤'
                : `第 ${currentDish.order} 道已封盤`}
            </div>

            <h2 className="text-xl font-black text-xuan-ink">
              {state.stage === 'ALL_LOCKED_WAIT_VIDEO'
                ? '請觀賞影片，播畢後統一對答案'
                : '請靜候進入下一道菜'}
            </h2>

            {state.stage === 'ALL_LOCKED_WAIT_VIDEO' ? (
              <div className="space-y-2.5 text-left">
                {ANCIENT_RECIPES.map((dish) => {
                  const picked =
                    submittedPlates[dish.id] ||
                    state.submissions?.[dish.id]?.[playerId]?.selectedIds ||
                    [];
                  return (
                    <div
                      key={dish.id}
                      className="p-3.5 rounded-lg bg-xuan-bg border border-xuan-border space-y-1.5"
                    >
                      <div className="text-xs font-bold text-xuan-gold">
                        第 {dish.order} 道
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {picked.length > 0 ? (
                          picked.map((id) => {
                            const ing = dish.ingredients.find((i) => i.id === id);
                            return ing ? (
                              <span
                                key={id}
                                className="px-2.5 py-1 rounded bg-xuan-card border border-xuan-borderDark text-xs font-bold text-xuan-ink"
                              >
                                {ing.name}
                              </span>
                            ) : null;
                          })
                        ) : (
                          <span className="text-xs text-xuan-inkMuted">未作答</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-xuan-bg border border-xuan-border space-y-2 text-left">
                <div className="text-xs font-bold text-xuan-gold tracking-widest">
                  您本道菜封存的食材組合：
                </div>
                {isPlateSubmitted ? (
                  <div className="flex flex-wrap gap-2">
                    {(myLockedSelection || []).map((id) => {
                      const ing = currentDish.ingredients.find((i) => i.id === id);
                      return ing ? (
                        <span
                          key={id}
                          className="px-3 py-1 rounded bg-xuan-card border border-xuan-borderDark text-sm font-bold text-xuan-ink"
                        >
                          {ing.name}
                        </span>
                      ) : null;
                    })}
                  </div>
                ) : (
                  <div className="text-sm text-xuan-inkMuted">本道菜尚未提交選擇</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ===================== 步驟 4：REVEAL_ANSWERS（正式揭曉菜名＋個人核對） ===================== */}
        {state.stage === 'REVEAL_ANSWERS' && (
          <div className="space-y-4 animate-fade-in">
            <div className="manuscript-frame p-5 rounded-xl text-center space-y-2">
              <div className="text-base font-bold text-xuan-gold tracking-[0.15em]">
                第 {currentDish.order} 道：【{currentDish.name}】
              </div>
              <h2 className="text-3xl font-black text-xuan-ink">
                命中{' '}
                <span className="text-xuan-jade font-mono text-4xl">
                  {personalReveal.hitCount}
                </span>{' '}
                / {currentDish.requiredCount} 樣
              </h2>
              <p className="text-base text-xuan-inkLight">
                {personalReveal.hitCount === currentDish.requiredCount
                  ? '全數命中！深得古籍飲食精髓！'
                  : personalReveal.hitCount >=
                    Math.ceil(currentDish.requiredCount / 2)
                  ? '頗具慧眼，已掌握多數關鍵食材。'
                  : '古法奧妙，不妨參考下方原典解析。'}
              </p>
            </div>

            {personalReveal.picked.length > 0 && (
              <div className="manuscript-frame p-4 rounded-xl space-y-3">
                <div className="text-base font-black text-xuan-ink tracking-wider">
                  您選擇的盤中食材：
                </div>
                {personalReveal.picked.map((id) => {
                  const ing = currentDish.ingredients.find((i) => i.id === id);
                  if (!ing) return null;
                  return (
                    <div
                      key={id}
                      className={`p-4 rounded-lg border text-base space-y-1.5 ${
                        ing.isCorrect
                          ? 'bg-xuan-jade/10 border-xuan-jade'
                          : 'bg-xuan-cinnabar/5 border-xuan-cinnabar/50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-black text-lg text-xuan-ink">
                          {ing.name}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-bold text-base ${
                            ing.isCorrect
                              ? 'text-xuan-jade'
                              : 'text-xuan-cinnabar'
                          }`}
                        >
                          {ing.isCorrect ? (
                            <>
                              <CheckCircle2 className="w-5 h-5" />
                              <span>正解</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="w-5 h-5" />
                              <span>誤選</span>
                            </>
                          )}
                        </span>
                      </div>
                      <p className="text-xuan-inkLight leading-relaxed">
                        {ing.note}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {personalReveal.missed.length > 0 && (
              <div className="manuscript-frame p-4 rounded-xl space-y-3">
                <div className="text-base font-black text-xuan-cinnabar tracking-wider">
                  遺珠補遺（原典正宗食材）：
                </div>
                {personalReveal.missed.map((ing) => (
                  <div
                    key={ing.id}
                    className="p-3.5 rounded-lg bg-xuan-bg border border-dashed border-xuan-borderDark text-base space-y-1"
                  >
                    <div className="font-black text-lg text-xuan-ink">
                      {ing.name}
                    </div>
                    <p className="text-xuan-inkLight leading-relaxed">
                      {ing.note}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ===================== 階段 5：LEADERBOARD（個人總命中與總秒數） ===================== */}
        {state.stage === 'LEADERBOARD' && (
          <div className="manuscript-frame p-7 rounded-xl text-center space-y-4 animate-fade-in">
            <Award className="w-12 h-12 mx-auto text-xuan-cinnabar" />
            <div className="inline-block cinnabar-stamp px-4 py-1 text-base rounded-sm">
              展演圓滿落幕
            </div>
            <h2 className="text-3xl font-black text-xuan-ink">{nickname}</h2>
            <div className="space-y-1.5">
              <p className="text-lg text-xuan-inkLight">
                累計命中{' '}
                <strong className="font-mono text-4xl text-xuan-jade mx-1">
                  {cumulativeStats.totalHits}
                </strong>{' '}
                樣正宗食材
              </p>
              <p className="text-base font-mono font-bold text-xuan-gold">
                四道菜累計作答總耗時：{cumulativeStats.totalTimeSec.toFixed(2)} 秒
              </p>
            </div>
            <p className="text-base text-xuan-inkMuted">
              請觀賞大螢幕揭曉本場食神金榜總排名
            </p>
          </div>
        )}
      </main>
    </div>
  );
};
