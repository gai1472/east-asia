import React from 'react';
import { PantryIngredient } from '../types/game';
import { X } from 'lucide-react';

interface PlatingVisualProps {
  /** 目前已擺上盤子的食材清單 */
  platedIngredients: PantryIngredient[];
  /** 本道菜應選食材總數 */
  requiredCount: number;
  /** 視覺模式：blind（步驟 2 盲選，絕不顯示對錯）、locked（封盤待播影片）、reveal（步驟 4 開盤對答案） */
  mode: 'blind' | 'locked' | 'reveal';
  /** 選填：各食材得票數（於大螢幕展示熱度） */
  voteCounts?: Record<string, number>;
  /** 選填：主持人手動移除盤上某項食材之回調 */
  onRemoveItem?: (id: string) => void;
  /** 選填：自訂盤底題字 */
  dishTitle?: string;
}

// 盤面最多 6 處均勻擺盤座標（圓盤環狀錯落擺放，互不遮蔽）
const PLATE_SLOTS: Record<number, Array<{ left: string; top: string }>> = {
  1: [{ left: '50%', top: '50%' }],
  2: [
    { left: '34%', top: '50%' },
    { left: '66%', top: '50%' },
  ],
  3: [
    { left: '50%', top: '31%' },
    { left: '32%', top: '63%' },
    { left: '68%', top: '63%' },
  ],
  4: [
    { left: '34%', top: '35%' },
    { left: '66%', top: '35%' },
    { left: '34%', top: '66%' },
    { left: '66%', top: '66%' },
  ],
  5: [
    { left: '50%', top: '27%' },
    { left: '28%', top: '46%' },
    { left: '72%', top: '46%' },
    { left: '36%', top: '71%' },
    { left: '64%', top: '71%' },
  ],
  6: [
    { left: '35%', top: '28%' },
    { left: '65%', top: '28%' },
    { left: '24%', top: '53%' },
    { left: '76%', top: '53%' },
    { left: '38%', top: '74%' },
    { left: '62%', top: '74%' },
  ],
};

export const PlatingVisual: React.FC<PlatingVisualProps> = ({
  platedIngredients,
  requiredCount,
  mode,
  voteCounts,
  onRemoveItem,
  dishTitle,
}) => {
  const count = Math.min(Math.max(platedIngredients.length, 1), 6);
  const slotLayout = PLATE_SLOTS[count] || PLATE_SLOTS[4];

  return (
    <div className="relative flex flex-col items-center justify-center w-full select-none py-2">
      {/* 古典青瓷大盤主結構 */}
      <div className="relative w-72 h-72 sm:w-80 sm:h-80 md:w-[360px] md:h-[360px] rounded-full flex items-center justify-center">
        {/* 盤底陰影 */}
        <div className="absolute inset-2 rounded-full bg-xuan-ink/15 blur-xl translate-y-4 pointer-events-none" />

        {/* 青瓷外沿（米白釉色＋古銅描金細線） */}
        <div
          className="relative w-full h-full rounded-full border-[3px] border-[#C6B292] shadow-paper flex items-center justify-center overflow-hidden"
          style={{
            background:
              'radial-gradient(circle at 32% 28%, #FFFFFF 0%, #F7F1E5 48%, #E7DBC7 85%, #D6C4A8 100%)',
          }}
        >
          {/* 內圈青花回紋細環 */}
          <div className="absolute inset-3.5 rounded-full border border-[#BFA988]/70 pointer-events-none" />
          <div className="absolute inset-5 rounded-full border border-dashed border-[#BFA988]/45 pointer-events-none" />

          {/* 盤心凹陷光影 */}
          <div
            className="absolute inset-8 rounded-full pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.65) 0%, rgba(235,224,205,0.45) 75%, rgba(196,176,145,0.35) 100%)',
              boxShadow: 'inset 0 6px 18px rgba(43, 35, 29, 0.08)',
            }}
          />

          {/* 盤底淡雅暗紋文字（空盤時顯示提示） */}
          {platedIngredients.length === 0 && (
            <div className="relative z-10 text-center px-6 space-y-1.5 pointer-events-none">
              <div className="text-xuan-inkMuted/60 text-xs tracking-[0.35em]">
                虛席備料盤
              </div>
              <div className="text-xuan-inkLight/80 text-sm font-bold tracking-widest">
                請自右側食材庫挑選 {requiredCount} 樣入盤
              </div>
              {dishTitle && (
                <div className="text-[11px] text-xuan-gold tracking-widest pt-1">
                  {dishTitle}
                </div>
              )}
            </div>
          )}

          {/* 盤內已放置之食材實體物件 */}
          {platedIngredients.map((ing, idx) => {
            const slot = slotLayout[idx % slotLayout.length];
            const votes = voteCounts?.[ing.id];

            // 步驟 2 盲選與步驟 3 封盤時：嚴格使用中性墨金框，絕不透漏對錯
            // 步驟 4 對答案時：依 isCorrect 蓋上石青「正解」或硃砂「相剋」印記
            const ringStyle =
              mode === 'reveal'
                ? ing.isCorrect
                  ? 'border-xuan-jade ring-4 ring-xuan-jade/25'
                  : 'border-xuan-cinnabar ring-4 ring-xuan-cinnabar/20 grayscale-[25%]'
                : 'border-[#A89373] ring-4 ring-[#D5C5AA]/40';

            return (
              <div
                key={ing.id}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center animate-plate-drop"
                style={{
                  left: slot.left,
                  top: slot.top,
                  animationDelay: `${idx * 60}ms`,
                }}
              >
                <div className="relative group">
                  <div
                    className={`w-16 h-16 md:w-[74px] md:h-[74px] rounded-full overflow-hidden border-2 bg-xuan-paper shadow-md flex items-center justify-center relative transition-all duration-500 ${ringStyle}`}
                  >
                    <span className="text-xl font-bold text-xuan-inkLight select-none">
                      {ing.icon}
                    </span>
                    {ing.image && (
                      <img
                        src={ing.image}
                        alt={ing.name}
                        className="absolute inset-0 w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.currentTarget as HTMLElement).style.display = 'none';
                        }}
                      />
                    )}
                  </div>

                  {/* 主持人手動移除按鈕（僅於盲選階段開放） */}
                  {mode === 'blind' && onRemoveItem && (
                    <button
                      onClick={() => onRemoveItem(ing.id)}
                      className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-xuan-ink text-xuan-paper hover:bg-xuan-cinnabar flex items-center justify-center shadow transition opacity-0 group-hover:opacity-100 cursor-pointer"
                      title="從盤中移出"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}

                  {/* 步驟 4 對答案印章徽記 */}
                  {mode === 'reveal' && (
                    <div
                      className={`absolute -top-2 -right-2 px-1.5 py-0.5 text-[10px] font-black rounded shadow-sm animate-stamp-drop ${
                        ing.isCorrect
                          ? 'bg-xuan-jade text-xuan-paper border border-xuan-paper'
                          : 'bg-xuan-cinnabar text-xuan-paper border border-xuan-paper'
                      }`}
                    >
                      {ing.isCorrect ? '正解' : '誤選'}
                    </div>
                  )}
                </div>

                {/* 食材名稱宣紙小箋 */}
                <div className="mt-1.5 px-2 py-0.5 rounded bg-xuan-paper/95 border border-xuan-border text-[11px] md:text-xs font-bold text-xuan-ink shadow-sm whitespace-nowrap flex items-center gap-1">
                  <span>{ing.name}</span>
                  {typeof votes === 'number' && votes > 0 && (
                    <span className="text-[10px] font-mono text-xuan-gold">
                      ({votes})
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {/* 封盤覆罩與硃砂「已封盤」大印（步驟 3 等待下半段影片） */}
          {mode === 'locked' && (
            <div className="absolute inset-0 z-30 bg-xuan-paper/45 backdrop-blur-[1.5px] flex items-center justify-center pointer-events-none">
              <div className="cinnabar-stamp px-6 py-3 rounded-sm text-2xl md:text-3xl bg-xuan-paper/90 shadow-stamp animate-stamp-drop">
                已封盤
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 盤底容量進度列 */}
      <div className="mt-2 flex items-center gap-2 text-xs text-xuan-inkLight font-semibold">
        <span>盤中已備食材：</span>
        <span className="font-mono font-bold text-xuan-ink">
          {platedIngredients.length} / {requiredCount}
        </span>
        {mode === 'blind' && (
          <span className="text-[11px] text-xuan-inkMuted">
            （盲選階段不揭曉正誤）
          </span>
        )}
      </div>

      <style>{`
        @keyframes plateDrop {
          0% {
            opacity: 0;
            transform: translate(-50%, -85%) scale(1.25);
          }
          70% {
            opacity: 1;
            transform: translate(-50%, -46%) scale(0.95);
          }
          100% {
            opacity: 1;
            transform: translate(-50%, -50%) scale(1);
          }
        }
        .animate-plate-drop {
          animation: plateDrop 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
      `}</style>
    </div>
  );
};
