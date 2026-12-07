export type GameStage =
  | 'LOBBY'
  | 'DISH_INTRO'
  | 'SELECTING'
  | 'LOCKED_WAIT_VIDEO'
  | 'ALL_LOCKED_WAIT_VIDEO'
  | 'REVEAL_ANSWERS'
  | 'LEADERBOARD';

export type IngredientCategory = 'main' | 'spice' | 'liquid' | 'technique' | 'side';

export interface PantryIngredient {
  id: string;
  name: string;
  category: IngredientCategory;
  icon: string;
  image?: string;
  isCorrect: boolean;
  /** 僅於步驟 4「對答案」階段揭曉，步驟 2 盲選時絕不曝光 */
  note: string;
}

export interface Dish {
  id: string;
  order: number;
  name: string;
  dynasty: string;
  bookTitle: string;
  author: string;
  sourceStory: string;
  promptText: string;
  /** 本道菜須自食材庫中挑選的數量（例如 4 樣） */
  requiredCount: number;
  timeLimit: number;
  heroImage: string;
  finalDishPhoto: string;
  failedDishPhoto: string;
  historicalFact: string;
  failReason: string;
  ingredients: PantryIngredient[];
}

export interface Player {
  id: string;
  nickname: string;
  joinedAt: number;
  lastActive: number;
}

export interface PlayerSubmission {
  playerId: string;
  selectedIds: string[];
  submittedAt: number;
  /** 該道菜作答耗時（秒，精準至小數第一位），同分時以總耗時較短者勝出 */
  elapsedSeconds?: number;
}

export interface DishLockRecord {
  dishId: string;
  /** 步驟 2 封盤時最終擺上大盤的食材 ID（依多數決或主持人手動擺盤） */
  platedIds: string[];
  voteCounts: Record<string, number>;
  totalSubmissions: number;
}

export interface GameState {
  stage: GameStage;
  currentDishIndex: number;
  sessionVersion: number;
  roomCode: string;
  players: Record<string, Player>;
  /** submissions[dishId][playerId] */
  submissions: Record<string, Record<string, PlayerSubmission>>;
  /** 現場舉手或代表上台點選時，主持人手動加入盤中的食材（若為空則自動取全場得票前 N 名） */
  manualPlatedIds: string[];
  /** 每道菜封盤後的歷史紀錄，供步驟 4 對答案與結尾排行使用 */
  lockedRecords: Record<string, DishLockRecord>;
  timerSeconds: number;
  isPaused: boolean;
}

export interface FirebaseConfigType {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}
