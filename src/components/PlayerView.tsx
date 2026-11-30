import React, { useState, useEffect, useMemo } from 'react';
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
} from 'lucide-react';

interface PlayerViewProps {
  state: GameState;
  roomCode: string;
}

const SESSION_PLAYER_ID_KEY = 'ancient_cuisine_v2_player_id';
const SESSION_PLAYER_NAME_KEY = 'ancient_cuisine_v2_player_name';
const SESSION_VERSION_KEY = 'ancient_cuisine_v2_session_version';
const SESSION_SUBMITTED_KEY = 'ancient_cuisine_v2_submitted_plates';

export const PlayerView: React.FC<PlayerViewProps> = ({ state, roomCode }) => {
  const [playerId, setPlayerId] = useState<string>('');
  const [nickname, setNickname] = useState<string>('');
  const [isJoined, setIsJoined] = useState<boolean>(false);
  const [isEditingName, setIsEditingName] = useState<boolean>(false);
  const [nameInput, setNameInput] = useState<string>('');

  // 本機暫存目前正在挑選中的食材 ID（未按封盤送出前可自由加減）
  const [draftSelectedIds, setDraftSelectedIds] = useState<string[]>([]);
  // 已封盤送出之各道菜紀錄：submittedPlates[dishId] = string[]
  const [submittedPlates, setSubmittedPlates] = useState<Record<string, string[]>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  // 手機端平滑本機倒數（減少跳動感，定期與大螢幕校正）
  const [displayTimer, setDisplayTimer] = useState<number>(state.timerSeconds || 60);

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

  // 手機端每秒獨立平滑倒數
  useEffect(() => {
    if (state.stage !== 'SELECTING' || state.isPaused) return;
    setDisplayTimer(state.timerSeconds);
    const id = window.setInterval(() => {
      setDisplayTimer((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [state.stage, state.isPaused, currentDish.id]);

  // 初始化或偵測新一場次重置（改用 localStorage：滑掉分頁重開會完整保留原本名號與紀錄；
  // 僅於主持人按下重置、雲端 sessionVersion 嚴格遞增時，才自動清空舊紀錄）
  useEffect(() => {
    const savedVersionNum = Number(localStorage.getItem(SESSION_VERSION_KEY) || '0');
    const currentVersionNum = Number(state.sessionVersion || 1);
    const synced = hasSyncedCloudMeta(roomCode);

    // 若先前在雲端尚未回傳時先入席（savedVersionNum === 0），首次收到雲端版本號時直接對齊而不登出
    if (synced && savedVersionNum === 0 && localStorage.getItem(SESSION_PLAYER_ID_KEY)) {
      localStorage.setItem(SESSION_VERSION_KEY, String(currentVersionNum));
    }

    if (synced && savedVersionNum > 0 && currentVersionNum > savedVersionNum) {
      localStorage.removeItem(SESSION_PLAYER_ID_KEY);
      localStorage.removeItem(SESSION_PLAYER_NAME_KEY);
      localStorage.removeItem(SESSION_SUBMITTED_KEY);
      localStorage.setItem(SESSION_VERSION_KEY, String(currentVersionNum));
      setPlayerId('');
      setNickname('');
      setIsJoined(false);
      setDraftSelectedIds([]);
      setSubmittedPlates({});
      return;
    }

    const savedId = localStorage.getItem(SESSION_PLAYER_ID_KEY);
    const savedName = localStorage.getItem(SESSION_PLAYER_NAME_KEY);
    const savedPlatesRaw = localStorage.getItem(SESSION_SUBMITTED_KEY);

    if (savedPlatesRaw) {
      try {
        setSubmittedPlates(JSON.parse(savedPlatesRaw));
      } catch {
        // ignore parse error
      }
    }

    // 僅從本機恢復席次與紀錄，不在載入瞬間盲目覆寫雲端，避免舊場次幽靈帳號在重置後復活
    if (savedId && savedName && !isJoined) {
      setPlayerId(savedId);
      setNickname(savedName);
      setIsJoined(true);
    }
  }, [roomCode, state.sessionVersion]);

  // 切換至新菜餚時清空草稿選取
  useEffect(() => {
    setDraftSelectedIds([]);
  }, [currentDish.id]);

  // 取得本道菜是否已封盤送出
  const myLockedSelection: string[] | undefined =
    submittedPlates[currentDish.id] ||
    state.submissions?.[currentDish.id]?.[playerId]?.selectedIds;

  const isPlateSubmitted = Boolean(myLockedSelection && myLockedSelection.length > 0);

  // 入席或改名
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

  // 勾選／取消食材（最多選 requiredCount 樣）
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

  // 送出擺盤並封盤（單次 REST PUT，寫完立即釋放連線）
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
    const chosen = [...draftSelectedIds];
    const nextMap = {
      ...submittedPlates,
      [currentDish.id]: chosen,
    };
    setSubmittedPlates(nextMap);
    localStorage.setItem(SESSION_SUBMITTED_KEY, JSON.stringify(nextMap));

    await submitPlateSelection(roomCode, currentDish.id, playerId, chosen);
    setIsSubmitting(false);
  };

  // 步驟 4 個人對答案統計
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

  // 累計四道菜總命中數
  const cumulativeHits = useMemo(() => {
    let total = 0;
    ANCIENT_RECIPES.forEach((dish) => {
      const picked =
        submittedPlates[dish.id] ||
        state.submissions?.[dish.id]?.[playerId]?.selectedIds ||
        [];
      const correctIds = dish.ingredients
        .filter((i) => i.isCorrect)
        .map((i) => i.id);
      total += picked.filter((id) => correctIds.includes(id)).length;
    });
    return total;
  }, [submittedPlates, state.submissions, playerId]);

  // ===================== 未入席：宣紙請帖自訂名號 =====================
  if (!isJoined) {
    return (
      <div className="min-h-screen flex items-center justify-center p-5 font-serif">
        <form
          onSubmit={handleJoinOrRename}
          className="w-full max-w-sm manuscript-frame p-7 rounded-xl space-y-6 text-center animate-fade-in"
        >
          <div className="space-y-2">
            <div className="inline-block cinnabar-stamp px-3 py-0.5 text-xs rounded-sm">
              古食烹宴 · 賓客請帖
            </div>
            <h1 className="text-2xl font-black tracking-[0.2em] text-xuan-ink pt-1">
              東亞飲食文化實踐
            </h1>
            <p className="text-xs text-xuan-inkLight leading-relaxed">
              請題寫您的名號或姓名以領帖入席，參與現場食材擺盤挑戰
            </p>
          </div>

          <div className="space-y-3 text-left">
            <label className="block text-xs font-bold text-xuan-inkLight tracking-widest">
              賓客名號
            </label>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="例如：隨園門生、王小明"
              maxLength={14}
              required
              autoFocus
              className="w-full px-4 py-3 rounded-lg bg-xuan-card border-2 border-xuan-border focus:border-xuan-cinnabar focus:outline-none text-xuan-ink font-bold text-base"
            />
          </div>

          <button
            type="submit"
            className="w-full py-3.5 rounded-lg bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper font-black text-base tracking-[0.25em] shadow-stamp transition cursor-pointer"
          >
            領帖入席
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col max-w-md mx-auto font-serif pb-16">
      {/* 手機端頂部名牌列 */}
      <header className="px-4 py-3 bg-xuan-paper/95 border-b border-xuan-border flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded border border-xuan-cinnabar bg-xuan-cinnabar/10 text-xuan-cinnabar font-black text-xs flex items-center justify-center shrink-0">
            席
          </span>
          {isEditingName ? (
            <form onSubmit={handleJoinOrRename} className="flex items-center gap-1.5">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                maxLength={14}
                className="w-28 px-2 py-0.5 text-xs rounded border border-xuan-borderDark bg-xuan-card font-bold"
                autoFocus
              />
              <button
                type="submit"
                className="px-2 py-0.5 rounded bg-xuan-cinnabar text-xuan-paper text-[11px] font-bold"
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
              className="flex items-center gap-1.5 text-sm font-black text-xuan-ink truncate"
            >
              <span className="truncate">{nickname}</span>
              <Edit3 className="w-3.5 h-3.5 text-xuan-inkMuted shrink-0" />
            </button>
          )}
        </div>

        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded bg-xuan-bg border border-xuan-border text-xuan-inkLight shrink-0">
          {state.stage === 'LOBBY'
            ? '候宴入席中'
            : `第 ${currentDish.order} 道 · ${currentDish.name.slice(0, 6)}`}
        </span>
      </header>

      <main className="flex-1 p-4 flex flex-col justify-center space-y-4">
        {/* ===================== 待機階段：大廳 / 題解 ===================== */}
        {(state.stage === 'LOBBY' || state.stage === 'DISH_INTRO') && (
          <div className="manuscript-frame p-7 rounded-xl text-center space-y-5 animate-fade-in">
            <div className="w-14 h-14 mx-auto rounded-full bg-xuan-bg border-2 border-xuan-borderDark flex items-center justify-center text-xuan-cinnabar">
              <BookOpen className="w-6 h-6" />
            </div>

            <div className="space-y-2">
              <div className="inline-block cinnabar-stamp px-3 py-0.5 text-[11px] rounded-sm">
                {state.stage === 'LOBBY'
                  ? '入席成功'
                  : `第 ${currentDish.order} 道佳饌`}
              </div>
              <h2 className="text-xl font-black tracking-[0.15em] text-xuan-ink pt-1">
                {state.stage === 'LOBBY'
                  ? '請專注大螢幕 · 靜候開宴'
                  : currentDish.name}
              </h2>
            </div>
          </div>
        )}

        {/* ===================== 步驟 2：SELECTING（食材庫多選擺盤 — 嚴格不顯示答案） ===================== */}
        {state.stage === 'SELECTING' && (
          <div className="space-y-4 animate-fade-in">
            {/* 題目與已選計數列 */}
            <div className="manuscript-frame p-4 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-xuan-cinnabar tracking-widest">
                  步驟 2 · 選食材入盤
                </span>
                <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-xuan-ink">
                  <Clock className="w-3.5 h-3.5 text-xuan-cinnabar" />
                  <span>{displayTimer} 秒</span>
                </div>
              </div>
              <h2 className="text-base font-black text-xuan-ink leading-snug">
                {currentDish.name}：請選出 {currentDish.requiredCount} 樣食材
              </h2>
              <div className="flex items-center justify-between text-xs text-xuan-inkLight pt-1">
                <span>
                  目前進度：
                  <strong className="font-mono text-xuan-cinnabar ml-1">
                    {isPlateSubmitted
                      ? currentDish.requiredCount
                      : draftSelectedIds.length}{' '}
                    / {currentDish.requiredCount}
                  </strong>
                </span>
                <span className="text-[11px] text-xuan-inkMuted">
                  封盤後待影片結束對答案
                </span>
              </div>
            </div>

            {/* 若已封盤送出，顯示鎖定狀態（絕不劇透答案） */}
            {isPlateSubmitted ? (
              <div className="manuscript-frame p-6 rounded-xl text-center space-y-4 animate-fade-in">
                <div className="inline-block cinnabar-stamp px-5 py-1.5 text-lg rounded-sm animate-stamp-drop">
                  已封盤送出
                </div>
                <p className="text-xs text-xuan-inkLight leading-relaxed">
                  您為【{currentDish.name}】挑選的食材組合已鎖定紀錄，請抬頭觀看大螢幕擺盤與下半段影片！
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {(myLockedSelection || []).map((id) => {
                    const ing = currentDish.ingredients.find((i) => i.id === id);
                    return ing ? (
                      <span
                        key={id}
                        className="px-3 py-1.5 rounded bg-xuan-bg border border-xuan-borderDark text-xs font-bold text-xuan-ink"
                      >
                        {ing.name}
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
            ) : (
              <>
                {/* 兩欄式宣紙食材庫多選卡片 */}
                <div className="grid grid-cols-2 gap-2.5">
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
                        className={`p-3 rounded-xl border-2 text-left transition flex flex-col items-center text-center gap-2 relative ${
                          isSelected
                            ? 'bg-xuan-paper border-xuan-cinnabar shadow-card'
                            : isFull
                            ? 'bg-xuan-bg/60 border-xuan-border/50 opacity-50'
                            : 'bg-xuan-card border-xuan-border active:scale-95'
                        }`}
                      >
                        {isSelected && (
                          <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-xuan-cinnabar text-xuan-paper flex items-center justify-center shadow-sm">
                            <Check className="w-3 h-3" />
                          </div>
                        )}

                        <div className="w-14 h-14 rounded-full overflow-hidden border border-xuan-borderDark bg-xuan-bg relative flex items-center justify-center">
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

                        <span className="text-xs font-black text-xuan-ink leading-tight">
                          {ing.name}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* 封盤送出按鈕 */}
                <button
                  type="button"
                  disabled={
                    draftSelectedIds.length !== currentDish.requiredCount ||
                    isSubmitting
                  }
                  onClick={handleSubmitPlate}
                  className={`w-full py-3.5 rounded-xl font-black text-base tracking-[0.2em] transition flex items-center justify-center gap-2 ${
                    draftSelectedIds.length === currentDish.requiredCount
                      ? 'bg-xuan-cinnabar hover:bg-xuan-cinnabarDark text-xuan-paper shadow-stamp'
                      : 'bg-xuan-border/60 text-xuan-inkMuted cursor-not-allowed'
                  }`}
                >
                  <Lock className="w-4 h-4" />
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

        {/* ===================== 步驟 3：LOCKED_WAIT_VIDEO / ALL_LOCKED_WAIT_VIDEO（封盤待機） ===================== */}
        {(state.stage === 'LOCKED_WAIT_VIDEO' ||
          state.stage === 'ALL_LOCKED_WAIT_VIDEO') && (
          <div className="manuscript-frame p-6 rounded-xl text-center space-y-5 animate-fade-in">
            <div className="inline-block cinnabar-stamp px-5 py-1.5 text-lg rounded-sm">
              {state.stage === 'ALL_LOCKED_WAIT_VIDEO'
                ? '四道佳饌全數封盤'
                : '本道菜已封盤'}
            </div>

            <div className="space-y-1.5">
              <h2 className="text-lg font-black text-xuan-ink">
                {state.stage === 'ALL_LOCKED_WAIT_VIDEO'
                  ? '請觀賞影片，播畢後統一對答案'
                  : '請靜候進入下一道菜'}
              </h2>
            </div>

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
                      className="p-3 rounded-lg bg-xuan-bg border border-xuan-border space-y-1.5"
                    >
                      <div className="text-[11px] font-bold text-xuan-gold">
                        第 {dish.order} 道：{dish.name}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {picked.length > 0 ? (
                          picked.map((id) => {
                            const ing = dish.ingredients.find((i) => i.id === id);
                            return ing ? (
                              <span
                                key={id}
                                className="px-2 py-0.5 rounded bg-xuan-card border border-xuan-borderDark text-[11px] font-bold text-xuan-ink"
                              >
                                {ing.name}
                              </span>
                            ) : null;
                          })
                        ) : (
                          <span className="text-[11px] text-xuan-inkMuted">
                            未作答
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-xuan-bg border border-xuan-border space-y-2 text-left">
                <div className="text-[11px] font-bold text-xuan-gold tracking-widest">
                  您本道菜封存的食材組合：
                </div>
                {isPlateSubmitted ? (
                  <div className="flex flex-wrap gap-2">
                    {(myLockedSelection || []).map((id) => {
                      const ing = currentDish.ingredients.find((i) => i.id === id);
                      return ing ? (
                        <span
                          key={id}
                          className="px-2.5 py-1 rounded bg-xuan-card border border-xuan-borderDark text-xs font-bold text-xuan-ink"
                        >
                          {ing.name}
                        </span>
                      ) : null;
                    })}
                  </div>
                ) : (
                  <div className="text-xs text-xuan-inkMuted">
                    本道菜尚未提交選擇
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ===================== 步驟 4：REVEAL_ANSWERS（對答案：個人逐項核對） ===================== */}
        {state.stage === 'REVEAL_ANSWERS' && (
          <div className="space-y-4 animate-fade-in">
            <div className="manuscript-frame p-5 rounded-xl text-center space-y-2">
              <div className="text-xs font-bold text-xuan-gold tracking-[0.2em]">
                步驟 4 · 個人對答案成績單
              </div>
              <h2 className="text-2xl font-black text-xuan-ink">
                命中{' '}
                <span className="text-xuan-jade font-mono text-3xl">
                  {personalReveal.hitCount}
                </span>{' '}
                / {currentDish.requiredCount} 樣
              </h2>
              <p className="text-xs text-xuan-inkLight">
                {personalReveal.hitCount === currentDish.requiredCount
                  ? '全數命中！深得古籍飲食精髓！'
                  : personalReveal.hitCount >=
                    Math.ceil(currentDish.requiredCount / 2)
                  ? '頗具慧眼，已掌握多數關鍵食材。'
                  : '古法奧妙，不妨參考下方原典解析。'}
              </p>
            </div>

            {/* 自己選的項目逐一標記正誤 */}
            {personalReveal.picked.length > 0 && (
              <div className="manuscript-frame p-4 rounded-xl space-y-2.5">
                <div className="text-xs font-black text-xuan-ink tracking-wider">
                  您選擇的盤中食材：
                </div>
                {personalReveal.picked.map((id) => {
                  const ing = currentDish.ingredients.find((i) => i.id === id);
                  if (!ing) return null;
                  return (
                    <div
                      key={id}
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        ing.isCorrect
                          ? 'bg-xuan-jade/10 border-xuan-jade'
                          : 'bg-xuan-cinnabar/5 border-xuan-cinnabar/50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-black text-sm text-xuan-ink">
                          {ing.name}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            ing.isCorrect
                              ? 'text-xuan-jade'
                              : 'text-xuan-cinnabar'
                          }`}
                        >
                          {ing.isCorrect ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>正解</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="w-3.5 h-3.5" />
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

            {/* 補列遺漏之正宗食材 */}
            {personalReveal.missed.length > 0 && (
              <div className="manuscript-frame p-4 rounded-xl space-y-2.5">
                <div className="text-xs font-black text-xuan-cinnabar tracking-wider">
                  遺珠補遺（原典正宗食材）：
                </div>
                {personalReveal.missed.map((ing) => (
                  <div
                    key={ing.id}
                    className="p-2.5 rounded-lg bg-xuan-bg border border-dashed border-xuan-borderDark text-xs space-y-0.5"
                  >
                    <div className="font-black text-xuan-ink">{ing.name}</div>
                    <p className="text-xuan-inkLight leading-relaxed">
                      {ing.note}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ===================== 階段 5：LEADERBOARD（個人總成績結算） ===================== */}
        {state.stage === 'LEADERBOARD' && (
          <div className="manuscript-frame p-7 rounded-xl text-center space-y-4 animate-fade-in">
            <Award className="w-10 h-10 mx-auto text-xuan-cinnabar" />
            <div className="inline-block cinnabar-stamp px-3 py-0.5 text-xs rounded-sm">
              展演圓滿落幕
            </div>
            <h2 className="text-2xl font-black text-xuan-ink">
              {nickname}
            </h2>
            <p className="text-sm text-xuan-inkLight">
              您於四道傳世古菜中共累計命中{' '}
              <strong className="font-mono text-2xl text-xuan-jade mx-1">
                {cumulativeHits}
              </strong>{' '}
              樣正宗食材！
            </p>
            <p className="text-xs text-xuan-inkMuted">
              請觀賞大螢幕揭曉本場食神金榜總排名
            </p>
          </div>
        )}
      </main>
    </div>
  );
};
