import React, { useEffect, useState } from 'react';

interface IngredientInPot {
  id: string;
  name: string;
  isCorrect: boolean;
  icon: string;
  image?: string;
  category?: 'main' | 'spice' | 'liquid' | 'technique' | 'side';
}

interface PotVisualProps {
  brothColor: string;
  flameLevel: 'off' | 'low' | 'medium' | 'high';
  ingredients: IngredientInPot[];
  isBoiling?: boolean;
  latestDroppedIngredient?: IngredientInPot | null;
}

// 鍋內固體食材散列定位（分散在不同水位與象限，各居其位不擠壓）
const INGREDIENT_POSITIONS = [
  { left: '26%', top: '52%' }, // 1: 左側中前
  { left: '68%', top: '42%' }, // 2: 右後方
  { left: '46%', top: '62%' }, // 3: 正前方
  { left: '74%', top: '64%' }, // 4: 右側前
  { left: '32%', top: '34%' }, // 5: 左後側
  { left: '54%', top: '28%' }, // 6: 正後方
];

export const PotVisual: React.FC<PotVisualProps> = ({
  brothColor,
  flameLevel,
  ingredients,
  isBoiling = true,
  latestDroppedIngredient,
}) => {
  const [isPlunging, setIsPlunging] = useState<boolean>(false);
  const [showSplash, setShowSplash] = useState<boolean>(false);
  const [showLiquidBloom, setShowLiquidBloom] = useState<boolean>(false);
  const [justSurfacedId, setJustSurfacedId] = useState<string | null>(null);

  // 判斷是否為液態調料或收汁技法（液態/技法入鍋後化入湯底，固體則持久沉浮）
  const isLiquidCategory = (ing: IngredientInPot) =>
    ing.category === 'liquid' ||
    ing.category === 'technique' ||
    ing.id.includes('liquid') ||
    ing.id.includes('technique');

  // 當有最新食材結算下鍋時，依物質型態觸發溶解或沉浮動畫
  useEffect(() => {
    if (latestDroppedIngredient) {
      const isLiquid = isLiquidCategory(latestDroppedIngredient);
      setIsPlunging(true);
      setShowSplash(false);
      setShowLiquidBloom(false);
      setJustSurfacedId(null);

      // 0.45 秒後墜入湯面，激起水花與波紋
      const splashTimer = setTimeout(() => {
        setShowSplash(true);
        if (isLiquid) {
          setShowLiquidBloom(true);
        } else {
          setJustSurfacedId(latestDroppedIngredient.id);
        }
      }, 450);

      // 1.35 秒後完成入鍋溶合或沉浮下潛流程
      const finishTimer = setTimeout(() => {
        setIsPlunging(false);
        setShowSplash(false);
        setShowLiquidBloom(false);
      }, 1350);

      // 2.2 秒後穩定歸位
      const settleTimer = setTimeout(() => {
        setJustSurfacedId(null);
      }, 2200);

      return () => {
        clearTimeout(splashTimer);
        clearTimeout(finishTimer);
        clearTimeout(settleTimer);
      };
    }
  }, [latestDroppedIngredient]);

  // 鍋中持久保留之固態食材（生栗、肉片、蔥段、八角等）
  const persistentSolids = ingredients.filter((ing) => !isLiquidCategory(ing));

  // 若固態新食材正在空中墜落尚未入水，水中暫不顯示該項
  const displayedSolidIngredients =
    isPlunging && latestDroppedIngredient && !isLiquidCategory(latestDroppedIngredient)
      ? persistentSolids.filter((ing) => ing.id !== latestDroppedIngredient.id)
      : persistentSolids;

  // 鍋內是否已有液態底料或酒引融入（若是則湯面泛起油潤光澤微粒）
  const hasLiquidInPot = ingredients.some(isLiquidCategory);
  const isLatestLiquid = latestDroppedIngredient ? isLiquidCategory(latestDroppedIngredient) : false;

  return (
    <div className="relative flex flex-col items-center justify-center w-full max-w-lg mx-auto select-none py-3">
      {/* 頂部蒸氣動畫層 */}
      <div className="relative h-20 w-64 overflow-visible pointer-events-none flex justify-center">
        <div className="steam steam-1" />
        <div className="steam steam-2" />
        <div className="steam steam-3" />
        <div className="steam steam-4" />
      </div>

      {/* 墜落食材實體動畫層（空中撲通下墜至湯面） */}
      {isPlunging && latestDroppedIngredient && (
        <div
          className={`absolute top-2 z-30 pointer-events-none flex flex-col items-center ${
            isLatestLiquid ? 'animate-plunge-liquid' : 'animate-plunge-solid'
          }`}
        >
          <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-amber-300 shadow-2xl ring-4 ring-amber-400/40 bg-stone-900 relative flex items-center justify-center">
            <div className="text-3xl select-none pointer-events-none">
              {latestDroppedIngredient.icon}
            </div>
            {latestDroppedIngredient.image && (
              <img
                src={latestDroppedIngredient.image}
                alt={latestDroppedIngredient.name}
                className="absolute inset-0 w-full h-full object-cover"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.currentTarget as HTMLElement).style.display = 'none';
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* 鍋體主結構 */}
      <div className="relative w-80 h-64 md:w-96 md:h-72">
        {/* 雙側青銅耳/提把 */}
        <div className="absolute -left-6 top-16 w-8 h-16 rounded-l-2xl border-4 border-stone-800 bg-gradient-to-r from-stone-900 to-stone-700 shadow-xl" />
        <div className="absolute -right-6 top-16 w-8 h-16 rounded-r-2xl border-4 border-stone-800 bg-gradient-to-l from-stone-900 to-stone-700 shadow-xl" />

        {/* 鍋身外圈 */}
        <div className="relative w-full h-full rounded-b-[4.5rem] rounded-t-xl bg-gradient-to-b from-stone-800 via-stone-900 to-black border-4 border-stone-700 shadow-2xl overflow-hidden flex flex-col justify-end p-3">
          {/* 鍋口金屬包邊 */}
          <div className="absolute top-0 left-0 right-0 h-6 bg-gradient-to-r from-amber-800 via-amber-600 to-amber-800 border-b border-amber-950 shadow-inner flex items-center justify-center">
            <div className="w-56 h-1 bg-amber-300 opacity-30 rounded-full" />
          </div>

          {/* 鍋內深邃陰影 */}
          <div className="absolute top-6 left-2 right-2 bottom-2 rounded-b-[4rem] bg-stone-950 overflow-hidden">
            {/* 沸騰熱湯液面 */}
            <div
              className="absolute inset-x-0 bottom-0 top-6 rounded-b-[3.8rem] transition-colors duration-1000 ease-in-out overflow-hidden"
              style={{
                backgroundColor: brothColor || '#d48834',
              }}
            >
              {/* 液面深淺光澤 */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-white/20 pointer-events-none" />

              {/* 湯面油潤光澤浮動微粒（底料融化入味反饋） */}
              {hasLiquidInPot && (
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                  <div className="oil-sheen" style={{ left: '22%', top: '24%', width: 26, height: 16 }} />
                  <div className="oil-sheen" style={{ left: '58%', top: '34%', width: 34, height: 20, animationDelay: '1.2s' }} />
                  <div className="oil-sheen" style={{ left: '76%', top: '48%', width: 28, height: 18, animationDelay: '2.5s' }} />
                  <div className="oil-sheen" style={{ left: '36%', top: '64%', width: 30, height: 22, animationDelay: '3.8s' }} />
                </div>
              )}

              {/* 沸騰氣泡 */}
              {isBoiling && (
                <>
                  <div className="bubble bubble-1" />
                  <div className="bubble bubble-2" />
                  <div className="bubble bubble-3" />
                  <div className="bubble bubble-4" />
                  <div className="bubble bubble-5" />
                </>
              )}

              {/* 液態調料溶解擴散光環（維度二：液體交融漣漪） */}
              {showLiquidBloom && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="liquid-bloom liquid-bloom-1" />
                  <div className="liquid-bloom liquid-bloom-2" />
                </div>
              )}

              {/* 落水時的水花漣漪與飛濺水珠 */}
              {showSplash && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="splash-ring splash-ring-1" />
                  <div className="splash-ring splash-ring-2" />
                  <div className="splash-ring splash-ring-3" />

                  <div className="droplet droplet-1" />
                  <div className="droplet droplet-2" />
                  <div className="droplet droplet-3" />
                  <div className="droplet droplet-4" />

                  <div className="splash-steam" />
                </div>
              )}

              {/* 鍋內浮動固態食材物件（維度二：沉底緩緩浮起與煨煮熟化光澤） */}
              <div className="absolute inset-0 overflow-hidden pointer-events-none">
                {displayedSolidIngredients.map((ing, idx) => {
                  const pos = INGREDIENT_POSITIONS[idx % INGREDIENT_POSITIONS.length];
                  const isJustSurfaced = justSurfacedId === ing.id;

                  return (
                    <div
                      key={`${ing.id}-${idx}`}
                      className={`absolute rounded-full shadow-2xl transform -translate-x-1/2 -translate-y-1/2 transition-all duration-700 ${
                        isJustSurfaced ? 'animate-sink-resurface' : 'animate-bobbing'
                      } ${
                        ing.isCorrect
                          ? 'ring-2 ring-amber-300 shadow-[0_0_14px_rgba(245,158,11,0.6)]'
                          : 'ring-2 ring-red-600/90 shadow-[0_0_12px_rgba(220,38,38,0.5)] brightness-75 contrast-125'
                      }`}
                      style={{
                        left: pos.left,
                        top: pos.top,
                        animationDelay: isJustSurfaced ? '0s' : `${idx * 450}ms`,
                      }}
                    >
                      {/* 純食材照片圓形微縮物件（底層圖示托底，照片無縫覆蓋） */}
                      <div className="w-12 h-12 md:w-14 md:h-14 rounded-full overflow-hidden border-2 border-stone-800 bg-stone-900 shadow-inner relative flex items-center justify-center">
                        <div className="text-2xl select-none pointer-events-none">
                          {ing.icon}
                        </div>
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
                        {/* 正宗食材入味後之油光反射層 */}
                        {ing.isCorrect && (
                          <div className="absolute inset-0 bg-gradient-to-tr from-amber-500/20 via-transparent to-amber-200/40 pointer-events-none" />
                        )}
                      </div>

                      {/* 相剋食材警示徽章 */}
                      {!ing.isCorrect && (
                        <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 border border-white shadow-md flex items-center justify-center text-[9px] text-white font-bold">
                          ✕
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 古代青銅雷紋暗飾 */}
          <div className="absolute inset-x-4 bottom-2 h-4 border-t border-amber-900/40 flex justify-around items-center opacity-30 text-[9px] text-amber-500 pointer-events-none">
            <span>回</span>
            <span>回</span>
            <span>回</span>
            <span>回</span>
            <span>回</span>
            <span>回</span>
          </div>
        </div>

        {/* 鼎足 */}
        <div className="flex justify-between px-10 -mt-2">
          <div className="w-8 h-7 bg-stone-900 border-2 border-stone-700 rounded-b-lg shadow-md" />
          <div className="w-8 h-7 bg-stone-900 border-2 border-stone-700 rounded-b-lg shadow-md" />
        </div>
      </div>

      {/* 底部烹飪柴火 */}
      <div className="relative -mt-2 w-48 h-12 flex justify-center items-center pointer-events-none">
        {flameLevel !== 'off' && (
          <div
            className={`flame-container ${
              flameLevel === 'high'
                ? 'scale-125 brightness-125'
                : flameLevel === 'low'
                ? 'scale-75 opacity-70'
                : 'scale-100'
            } transition-all duration-500`}
          >
            <div className="flame flame-center" />
            <div className="flame flame-left" />
            <div className="flame flame-right" />
          </div>
        )}
      </div>

      <style>{`
        /* 固體食材墜落動態 */
        @keyframes plungeSolid {
          0% {
            transform: translateY(-80px) scale(1.6) rotate(-10deg);
            opacity: 0;
          }
          30% {
            opacity: 1;
          }
          65% {
            transform: translateY(115px) scale(1.1) rotate(5deg);
            opacity: 1;
          }
          85% {
            transform: translateY(135px) scale(0.9) rotate(0deg);
            opacity: 0.8;
          }
          100% {
            transform: translateY(125px) scale(1) rotate(0deg);
            opacity: 0;
          }
        }
        .animate-plunge-solid {
          animation: plungeSolid 0.65s cubic-bezier(0.55, 0.085, 0.68, 0.53) forwards;
        }

        /* 液態食材墜落並溶解於湯底動態 */
        @keyframes plungeLiquid {
          0% {
            transform: translateY(-80px) scale(1.6);
            opacity: 0;
          }
          30% {
            opacity: 1;
          }
          65% {
            transform: translateY(115px) scale(1.15);
            opacity: 0.95;
          }
          82% {
            transform: translateY(130px) scale(1.4);
            opacity: 0.7;
            filter: blur(1.5px);
          }
          100% {
            transform: translateY(142px) scale(1.9);
            opacity: 0;
            filter: blur(6px);
          }
        }
        .animate-plunge-liquid {
          animation: plungeLiquid 1.05s cubic-bezier(0.4, 0, 0.2, 1) forwards;
        }

        /* 液態調料溶解擴散油圈（維度二） */
        @keyframes liquidBloomWave {
          0% {
            transform: scale(0.15);
            opacity: 0.9;
          }
          60% {
            opacity: 0.5;
          }
          100% {
            transform: scale(4.8);
            opacity: 0;
          }
        }
        .liquid-bloom {
          position: absolute;
          width: 60px;
          height: 32px;
          border-radius: 50%;
          border: 2.5px solid rgba(251, 191, 36, 0.75);
          background: radial-gradient(ellipse at center, rgba(251, 191, 36, 0.35) 0%, rgba(217, 119, 6, 0.1) 60%, transparent 100%);
          filter: blur(1.5px);
          animation: liquidBloomWave 1.15s ease-out forwards;
        }
        .liquid-bloom-2 {
          animation-delay: 0.15s;
          border-color: rgba(245, 158, 11, 0.55);
        }

        /* 固體食材入水沉底後緩緩浮起（維度二） */
        @keyframes sinkAndResurface {
          0% {
            transform: translate(-50%, -50%) translateY(28px) scale(0.7);
            opacity: 0.35;
            filter: brightness(0.65) blur(1px);
          }
          45% {
            transform: translate(-50%, -50%) translateY(16px) scale(0.85);
            opacity: 0.75;
            filter: brightness(0.8);
          }
          78% {
            transform: translate(-50%, -50%) translateY(-6px) scale(1.08);
            opacity: 1;
            filter: brightness(1.2);
          }
          100% {
            transform: translate(-50%, -50%) translateY(0) scale(1);
            opacity: 1;
            filter: brightness(1);
          }
        }
        .animate-sink-resurface {
          animation: sinkAndResurface 1.35s cubic-bezier(0.2, 0.8, 0.3, 1) forwards;
        }

        /* 湯面油光微滴浮動（底料融入後持續溫潤反饋） */
        .oil-sheen {
          position: absolute;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(255, 230, 160, 0.45) 0%, rgba(245, 158, 11, 0.2) 60%, transparent 100%);
          border: 1px solid rgba(255, 255, 255, 0.3);
          filter: blur(0.5px);
          pointer-events: none;
          animation: oilDrift 5.5s infinite ease-in-out alternate;
        }
        @keyframes oilDrift {
          0% { transform: translate(0, 0) scale(1); }
          50% { transform: translate(5px, -4px) scale(1.15); }
          100% { transform: translate(-4px, 4px) scale(0.92); }
        }

        /* 水花擴散波紋 */
        .splash-ring {
          position: absolute;
          border-radius: 50%;
          border: 3px solid rgba(255, 255, 255, 0.85);
          animation: rippleWave 0.8s cubic-bezier(0.1, 0.8, 0.2, 1) forwards;
        }
        .splash-ring-1 { width: 10px; height: 10px; }
        .splash-ring-2 { width: 10px; height: 10px; animation-delay: 0.12s; }
        .splash-ring-3 { width: 10px; height: 10px; animation-delay: 0.24s; }

        @keyframes rippleWave {
          0% { transform: scale(0.2); opacity: 1; }
          100% { transform: scale(8.5); opacity: 0; }
        }

        /* 向上飛濺水珠 */
        .droplet {
          position: absolute;
          width: 6px;
          height: 10px;
          background: rgba(255, 255, 255, 0.9);
          border-radius: 50%;
          filter: blur(0.5px);
        }
        .droplet-1 { animation: splashDrop1 0.6s ease-out forwards; }
        .droplet-2 { animation: splashDrop2 0.65s ease-out forwards; }
        .droplet-3 { animation: splashDrop3 0.58s ease-out forwards; }
        .droplet-4 { animation: splashDrop4 0.62s ease-out forwards; }

        @keyframes splashDrop1 {
          0% { transform: translate(0, 0) scale(1); opacity: 1; }
          60% { transform: translate(-25px, -45px) scale(1.2); opacity: 0.9; }
          100% { transform: translate(-35px, -10px) scale(0.5); opacity: 0; }
        }
        @keyframes splashDrop2 {
          0% { transform: translate(0, 0) scale(1); opacity: 1; }
          60% { transform: translate(25px, -50px) scale(1.2); opacity: 0.9; }
          100% { transform: translate(35px, -15px) scale(0.5); opacity: 0; }
        }
        @keyframes splashDrop3 {
          0% { transform: translate(0, 0) scale(1); opacity: 1; }
          60% { transform: translate(-15px, -35px) scale(1); opacity: 0.9; }
          100% { transform: translate(-20px, 0px) scale(0.4); opacity: 0; }
        }
        @keyframes splashDrop4 {
          0% { transform: translate(0, 0) scale(1); opacity: 1; }
          60% { transform: translate(15px, -40px) scale(1); opacity: 0.9; }
          100% { transform: translate(20px, 0px) scale(0.4); opacity: 0; }
        }

        /* 激發蒸氣白煙 */
        .splash-steam {
          position: absolute;
          width: 45px;
          height: 45px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(255,255,255,0.7) 0%, rgba(255,255,255,0) 70%);
          filter: blur(6px);
          animation: steamPuff 0.7s ease-out forwards;
        }
        @keyframes steamPuff {
          0% { transform: scale(0.5) translateY(0); opacity: 0.8; }
          100% { transform: scale(2.8) translateY(-40px); opacity: 0; }
        }

        /* 浮水沉浮動態 */
        @keyframes bobbing {
          0%, 100% { transform: translate(-50%, -50%) translateY(0) rotate(-1deg); }
          50% { transform: translate(-50%, -50%) translateY(-6px) rotate(1.5deg); }
        }
        .animate-bobbing {
          animation: bobbing 3.2s ease-in-out infinite;
        }

        .steam {
          position: absolute;
          width: 34px;
          height: 85px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 70%);
          filter: blur(8px);
          animation: rise 3s infinite ease-out;
        }
        .steam-1 { left: 22%; animation-delay: 0s; }
        .steam-2 { left: 45%; animation-delay: 0.8s; }
        .steam-3 { left: 68%; animation-delay: 1.6s; }
        .steam-4 { left: 36%; animation-delay: 2.2s; }

        @keyframes rise {
          0% { transform: translateY(40px) scale(0.6); opacity: 0; }
          50% { opacity: 0.6; }
          100% { transform: translateY(-50px) scale(1.6); opacity: 0; }
        }

        .bubble {
          position: absolute;
          bottom: 8px;
          width: 14px;
          height: 14px;
          background: rgba(255, 255, 255, 0.4);
          border-radius: 50%;
          filter: blur(1px);
          animation: bubbleUp 2s infinite ease-in;
        }
        .bubble-1 { left: 20%; animation-delay: 0.2s; animation-duration: 2.1s; }
        .bubble-2 { left: 38%; animation-delay: 0.7s; animation-duration: 1.8s; }
        .bubble-3 { left: 58%; animation-delay: 1.2s; animation-duration: 2.4s; }
        .bubble-4 { left: 78%; animation-delay: 0.4s; animation-duration: 1.9s; }
        .bubble-5 { left: 48%; animation-delay: 1.5s; animation-duration: 2.2s; }

        @keyframes bubbleUp {
          0% { transform: translateY(0) scale(0.4); opacity: 0.2; }
          70% { opacity: 0.8; }
          100% { transform: translateY(-85px) scale(1.1); opacity: 0; }
        }

        .flame-container {
          position: relative;
          width: 100px;
          height: 40px;
          display: flex;
          justify-content: center;
        }
        .flame {
          position: absolute;
          bottom: 0;
          border-radius: 50% 50% 20% 20%;
          filter: blur(2px);
          animation: flicker 0.25s infinite alternate ease-in-out;
        }
        .flame-center {
          width: 38px;
          height: 45px;
          background: radial-gradient(circle, #fff 10%, #ffd000 40%, #ff4d00 80%);
        }
        .flame-left {
          left: 20px;
          width: 28px;
          height: 35px;
          background: radial-gradient(circle, #ffe600 20%, #ff3b00 80%);
          animation-delay: 0.08s;
        }
        .flame-right {
          right: 20px;
          width: 28px;
          height: 35px;
          background: radial-gradient(circle, #ffe600 20%, #ff3b00 80%);
          animation-delay: 0.16s;
        }

        @keyframes flicker {
          0% { transform: scale(0.95) rotate(-1deg); }
          100% { transform: scale(1.05) rotate(1deg); }
        }
      `}</style>
    </div>
  );
};
