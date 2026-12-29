'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import type { PetKind } from '@/lib/petto-nenrei';

/**
 * 計算機に入れた種類・満年齢を、本文の早見表に渡すための入れ物。
 * 早見表は本文（計算機の外）に置くので、印を付けるためにここで共有する
 */
export interface CurrentAge {
  kind: PetKind;
  /** 満年齢。未入力・エラーのときは null */
  years: number | null;
}

const Ctx = createContext<{ current: CurrentAge; setCurrent: (c: CurrentAge) => void } | null>(null);

export function CurrentAgeProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<CurrentAge>({ kind: 'small', years: null });
  return <Ctx.Provider value={{ current, setCurrent }}>{children}</Ctx.Provider>;
}

export function useCurrentAge() {
  return useContext(Ctx);
}
