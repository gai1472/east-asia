import {
  GameState,
  Player,
  PlayerSubmission,
  FirebaseConfigType,
} from '../types/game';

const FIREBASE_CONFIG_KEY = 'ancient_cuisine_firebase_config';
const LOCAL_STORAGE_STATE_KEY = 'ancient_cuisine_game_state_v2_';

/**
 * 內建 Firebase Realtime Database 設定（免長連線 REST API 模式）
 * 所有手機端與大螢幕端開啟即自動連線同步，不須手動設定。
 */
const BUILTIN_FIREBASE_CONFIG: FirebaseConfigType | null = {
  apiKey: 'rest-mode',
  authDomain: 'eastasia-df441.firebaseapp.com',
  databaseURL: 'https://eastasia-df441-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'eastasia-df441',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

// 初始遊戲狀態
export function createInitialState(roomCode: string): GameState {
  return {
    stage: 'LOBBY',
    currentDishIndex: 0,
    sessionVersion: 1,
    roomCode,
    players: {},
    submissions: {},
    manualPlatedIds: [],
    lockedRecords: {},
    timerSeconds: 45,
    isPaused: false,
  };
}

let activeFirebaseConfig: FirebaseConfigType | null = null;
let broadcastChannel: BroadcastChannel | null = null;

// 本地分頁監聽回調集合與最新記憶體快照
const localSubscribers: Map<string, Set<(state: GameState) => void>> = new Map();
const memoryStateCache: Map<string, GameState> = new Map();

// 防止 Host 寫入期間被舊的 in-flight GET 輪詢覆寫之序號鎖
let hostMutationEpoch = 0;

// 追蹤各房間是否已至少完成一次雲端 meta 同步（防止慢速網路下手機端誤用本機預設 version 導致被踢出）
const cloudSyncedRooms: Set<string> = new Set();

export function hasSyncedCloudMeta(roomCode: string): boolean {
  return !isFirebaseActive() || cloudSyncedRooms.has(roomCode);
}

// 輕量自動重試寫入（最多嘗試 3 次，吸收教室百人同時送出時偶發之 Wi-Fi 封包遺失）
async function fetchWithRetry(
  url: string,
  options: RequestInit,
  maxAttempts: number = 3
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, options);
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, attempt * 350));
    }
  }
  throw lastErr;
}

function notifySubscribers(roomCode: string, state: GameState) {
  memoryStateCache.set(roomCode, state);
  const subscribers = localSubscribers.get(roomCode);
  if (subscribers) {
    subscribers.forEach((callback) => {
      try {
        callback(state);
      } catch (err) {
        console.error('執行本地監聽回調錯誤：', err);
      }
    });
  }
}

if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    broadcastChannel = new BroadcastChannel('ancient_cuisine_v2_channel');
  } catch (e) {
    console.warn('此環境不支援 BroadcastChannel', e);
  }
}

export function getSavedFirebaseConfig(): FirebaseConfigType | null {
  if (BUILTIN_FIREBASE_CONFIG && BUILTIN_FIREBASE_CONFIG.databaseURL) {
    return BUILTIN_FIREBASE_CONFIG;
  }
  try {
    const raw = localStorage.getItem(FIREBASE_CONFIG_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.error('無法讀取 Firebase 設定', e);
  }
  return null;
}

export function saveFirebaseConfig(config: FirebaseConfigType) {
  localStorage.setItem(FIREBASE_CONFIG_KEY, JSON.stringify(config));
  initFirebaseClient(config);
}

export function initFirebaseClient(config: FirebaseConfigType): boolean {
  if (!config || !config.databaseURL) {
    activeFirebaseConfig = null;
    return false;
  }
  activeFirebaseConfig = {
    ...config,
    databaseURL: config.databaseURL.replace(/\/+$/, ''),
  };
  return true;
}

const initialConfig = getSavedFirebaseConfig();
if (initialConfig) {
  initFirebaseClient(initialConfig);
}

export function isFirebaseActive(): boolean {
  return Boolean(activeFirebaseConfig && activeFirebaseConfig.databaseURL);
}

function getFirebaseBaseUrl(): string | null {
  if (!activeFirebaseConfig?.databaseURL) return null;
  return activeFirebaseConfig.databaseURL.replace(/\/+$/, '');
}

// 取得最新本地快照狀態（優先取記憶體最新快照，避免讀到過期資料）
export function getLatestRoomState(roomCode: string): GameState {
  const cached = memoryStateCache.get(roomCode);
  if (cached) {
    return cached;
  }
  const localKey = LOCAL_STORAGE_STATE_KEY + roomCode;
  try {
    const raw = localStorage.getItem(localKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...createInitialState(roomCode),
        ...parsed,
        players: parsed.players || {},
        submissions: parsed.submissions || {},
        manualPlatedIds: parsed.manualPlatedIds || [],
        lockedRecords: parsed.lockedRecords || {},
      };
    }
  } catch (e) {
    console.error(e);
  }
  return createInitialState(roomCode);
}

function saveLocalAndBroadcast(roomCode: string, state: GameState) {
  notifySubscribers(roomCode, state);
  const localKey = LOCAL_STORAGE_STATE_KEY + roomCode;
  try {
    localStorage.setItem(localKey, JSON.stringify(state));
  } catch (e) {
    console.error('寫入 LocalStorage 失敗：', e);
  }
  if (broadcastChannel) {
    try {
      broadcastChannel.postMessage({
        type: 'ROOM_UPDATE',
        roomCode,
        state,
      });
    } catch (e) {
      console.error(e);
    }
  }
}

// 抽取精簡 Meta 物件（僅約 400 Bytes，供百人手機端極速輪詢）
function extractMeta(state: GameState) {
  return {
    stage: state.stage,
    currentDishIndex: state.currentDishIndex,
    sessionVersion: state.sessionVersion,
    roomCode: state.roomCode,
    manualPlatedIds: state.manualPlatedIds || [],
    lockedRecords: state.lockedRecords || {},
    timerSeconds: state.timerSeconds,
    isPaused: state.isPaused,
  };
}

/**
 * 監聽房間狀態（單一寫入權責分離＋免長連線 REST 輪詢架構）
 * - 主持端（host）：擁有 meta（階段、倒數、封盤）唯一寫入權，輪詢時僅合併雲端 players 與 submissions，
 *   徹底杜絕舊的 GET 回傳把大螢幕階段或倒數秒數覆寫跳回的問題。
 * - 手機端（player）：每 2 秒僅讀取精簡 /meta.json，不開啟 WebSocket，免費版可穩定承載 500 人以上。
 */
export function subscribeToRoom(
  roomCode: string,
  onUpdate: (state: GameState) => void,
  role: 'host' | 'player' = 'host'
): () => void {
  if (!localSubscribers.has(roomCode)) {
    localSubscribers.set(roomCode, new Set());
  }
  localSubscribers.get(roomCode)!.add(onUpdate);

  // 立即提供本機快取快照
  onUpdate(getLatestRoomState(roomCode));

  let pollTimer: number | null = null;
  let isCancelled = false;
  let isHostBootstrapped = false;

  const baseUrl = getFirebaseBaseUrl();
  if (baseUrl) {
    const pollOnce = async () => {
      if (isCancelled) return;
      const epochAtStart = hostMutationEpoch;

      try {
        if (role === 'player') {
          const res = await fetch(`${baseUrl}/rooms/${roomCode}/meta.json`, {
            cache: 'no-store',
          });
          if (!res.ok || isCancelled) return;
          const meta = await res.json();
          if (meta && !isCancelled) {
            cloudSyncedRooms.add(roomCode);
            const current = getLatestRoomState(roomCode);
            const merged: GameState = {
              ...current,
              stage: meta.stage || current.stage,
              currentDishIndex:
                typeof meta.currentDishIndex === 'number'
                  ? meta.currentDishIndex
                  : current.currentDishIndex,
              sessionVersion: meta.sessionVersion || current.sessionVersion,
              manualPlatedIds: meta.manualPlatedIds || [],
              lockedRecords: meta.lockedRecords || {},
              timerSeconds:
                typeof meta.timerSeconds === 'number'
                  ? meta.timerSeconds
                  : current.timerSeconds,
              isPaused: Boolean(meta.isPaused),
            };
            const localKey = LOCAL_STORAGE_STATE_KEY + roomCode;
            try {
              localStorage.setItem(localKey, JSON.stringify(merged));
            } catch {
              // ignore storage quota errors
            }
            notifySubscribers(roomCode, merged);
          }
        } else {
          // 主持端首次載入先檢查雲端是否有既有狀態；之後輪詢僅讀取 players 與 submissions，絕不覆寫本機 meta
          if (!isHostBootstrapped) {
            const res = await fetch(`${baseUrl}/rooms/${roomCode}.json`, {
              cache: 'no-store',
            });
            if (!res.ok || isCancelled || epochAtStart !== hostMutationEpoch) return;
            const raw = await res.json();
            isHostBootstrapped = true;

            if (raw && !isCancelled) {
              const meta = raw.meta || {};
              const merged: GameState = {
                ...createInitialState(roomCode),
                stage: meta.stage || 'LOBBY',
                currentDishIndex:
                  typeof meta.currentDishIndex === 'number'
                    ? meta.currentDishIndex
                    : 0,
                sessionVersion: meta.sessionVersion || 1,
                manualPlatedIds: meta.manualPlatedIds || [],
                lockedRecords: meta.lockedRecords || {},
                timerSeconds:
                  typeof meta.timerSeconds === 'number' ? meta.timerSeconds : 60,
                isPaused: Boolean(meta.isPaused),
                players: raw.players || {},
                submissions: raw.submissions || {},
              };
              const localKey = LOCAL_STORAGE_STATE_KEY + roomCode;
              try {
                localStorage.setItem(localKey, JSON.stringify(merged));
              } catch {
                // ignore
              }
              notifySubscribers(roomCode, merged);
            } else if (raw === null && !isCancelled) {
              const initial = createInitialState(roomCode);
              await fetch(`${baseUrl}/rooms/${roomCode}/meta.json`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(extractMeta(initial)),
              });
            }
          } else {
            // 常規輪詢：只抓觀眾入席名冊與擺盤投票，保留主持端本機最精準的 stage 與 timerSeconds
            const [playersRes, subsRes] = await Promise.all([
              fetch(`${baseUrl}/rooms/${roomCode}/players.json`, {
                cache: 'no-store',
              }),
              fetch(`${baseUrl}/rooms/${roomCode}/submissions.json`, {
                cache: 'no-store',
              }),
            ]);

            // 若在網路請求期間主持端剛執行了重置或模擬寫入，直接丟棄此筆過期回應
            if (isCancelled || epochAtStart !== hostMutationEpoch) return;

            const current = getLatestRoomState(roomCode);
            const nextPlayers = playersRes.ok
              ? (await playersRes.json()) || {}
              : current.players;
            const nextSubmissions = subsRes.ok
              ? (await subsRes.json()) || {}
              : current.submissions;

            if (isCancelled || epochAtStart !== hostMutationEpoch) return;

            const merged: GameState = {
              ...current,
              players: nextPlayers,
              submissions: nextSubmissions,
            };
            const localKey = LOCAL_STORAGE_STATE_KEY + roomCode;
            try {
              localStorage.setItem(localKey, JSON.stringify(merged));
            } catch {
              // ignore
            }
            notifySubscribers(roomCode, merged);
          }
        }
      } catch (err) {
        console.warn('REST 輪詢暫時失敗，將於下個週期重試：', err);
      }
    };

    pollOnce();
    const intervalMs = role === 'host' ? 1800 : 2000;
    pollTimer = window.setInterval(pollOnce, intervalMs);
  }

  const handleMessage = (event: MessageEvent) => {
    if (event.data?.type === 'ROOM_UPDATE' && event.data.roomCode === roomCode) {
      notifySubscribers(roomCode, event.data.state);
    }
  };

  if (broadcastChannel) {
    broadcastChannel.addEventListener('message', handleMessage);
  }

  const localKey = LOCAL_STORAGE_STATE_KEY + roomCode;
  const handleStorage = (e: StorageEvent) => {
    if (e.key === localKey && e.newValue) {
      try {
        notifySubscribers(roomCode, JSON.parse(e.newValue));
      } catch (err) {
        console.error(err);
      }
    }
  };
  window.addEventListener('storage', handleStorage);

  return () => {
    isCancelled = true;
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
    }
    const set = localSubscribers.get(roomCode);
    if (set) {
      set.delete(onUpdate);
      if (set.size === 0) {
        localSubscribers.delete(roomCode);
      }
    }
    if (broadcastChannel) {
      broadcastChannel.removeEventListener('message', handleMessage);
    }
    window.removeEventListener('storage', handleStorage);
  };
}

/**
 * 主持端更新房間 Meta 狀態
 * @param syncCloud 是否立即寫入 Firebase（倒數計時器每 5 秒同步一次即可，階段切換一律立即同步）
 */
export async function updateRoomMetaAtomic(
  roomCode: string,
  updater: (prev: GameState) => GameState,
  syncCloud: boolean = true
): Promise<GameState> {
  if (syncCloud) {
    hostMutationEpoch += 1;
  }
  const latest = getLatestRoomState(roomCode);
  const next = updater(latest);
  saveLocalAndBroadcast(roomCode, next);

  const baseUrl = getFirebaseBaseUrl();
  if (baseUrl && syncCloud) {
    try {
      await fetch(`${baseUrl}/rooms/${roomCode}/meta.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(extractMeta(next)),
      });
    } catch (err) {
      console.error('Firebase REST 寫入 meta 失敗：', err);
    }
  }
  return next;
}

/**
 * 完整覆寫房間狀態（僅用於重置整場展演或載入模擬大軍）
 */
export async function pushFullRoomState(
  roomCode: string,
  state: GameState
): Promise<void> {
  hostMutationEpoch += 1;
  saveLocalAndBroadcast(roomCode, state);

  const baseUrl = getFirebaseBaseUrl();
  if (baseUrl) {
    try {
      const payload = {
        meta: extractMeta(state),
        players: state.players || {},
        submissions: state.submissions || {},
      };
      await fetch(`${baseUrl}/rooms/${roomCode}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.error('Firebase REST 寫入完整房間狀態失敗：', err);
    }
  }
}

/**
 * 觀眾端入席／改名（原子路徑 PUT，百人同時寫入零衝突）
 */
export async function registerPlayerInRoom(
  roomCode: string,
  player: Player
): Promise<void> {
  const latest = getLatestRoomState(roomCode);
  const next: GameState = {
    ...latest,
    players: {
      ...(latest.players || {}),
      [player.id]: player,
    },
  };
  saveLocalAndBroadcast(roomCode, next);

  const baseUrl = getFirebaseBaseUrl();
  if (baseUrl) {
    try {
      await fetchWithRetry(`${baseUrl}/rooms/${roomCode}/players/${player.id}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(player),
      });
    } catch (err) {
      console.error('Firebase REST 註冊食客失敗（已重試 3 次）：', err);
    }
  }
}

/**
 * 觀眾端送出某道菜的多選食材擺盤（原子路徑 PUT + 自動重試，零覆蓋風險）
 */
export async function submitPlateSelection(
  roomCode: string,
  dishId: string,
  playerId: string,
  selectedIds: string[],
  elapsedSeconds?: number
): Promise<void> {
  const submission: PlayerSubmission = {
    playerId,
    selectedIds,
    submittedAt: Date.now(),
    elapsedSeconds:
      typeof elapsedSeconds === 'number'
        ? Math.round(elapsedSeconds * 100) / 100
        : undefined,
  };

  const latest = getLatestRoomState(roomCode);
  const dishSubs = latest.submissions?.[dishId] || {};
  const next: GameState = {
    ...latest,
    submissions: {
      ...(latest.submissions || {}),
      [dishId]: {
        ...dishSubs,
        [playerId]: submission,
      },
    },
  };
  saveLocalAndBroadcast(roomCode, next);

  const baseUrl = getFirebaseBaseUrl();
  if (baseUrl) {
    try {
      await fetchWithRetry(
        `${baseUrl}/rooms/${roomCode}/submissions/${dishId}/${playerId}.json`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(submission),
        }
      );
    } catch (err) {
      console.error('Firebase REST 送出擺盤失敗（已重試 3 次）：', err);
    }
  }
}
