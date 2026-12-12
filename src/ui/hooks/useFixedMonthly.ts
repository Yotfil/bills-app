import { useEffect, useState } from 'react';
import { useSessionStore } from '../../store/sessionStore';
import { subscribeFixedMonthly } from '../../data/fixedMonthlyRepository';
import type { FixedObligationMonthly } from '../../domain/types';

// Suscribe a los fijos de un mes concreto (CLAUDE.md §8.3) en tiempo real. Re-suscribe al
// cambiar de mes o de usuario. El disponible real y los totales se derivan de estos datos.
export function useFixedMonthly(month: string): {
  items: FixedObligationMonthly[];
  loading: boolean;
} {
  const uid = useSessionStore((s) => s.user?.uid);
  const [items, setItems] = useState<FixedObligationMonthly[]>([]);
  // De qué usuario y mes son los `items` que hay. Mientras no coincida con lo pedido, se está cargando:
  // así el primer render tras cambiar de mes ya dice "cargando" en vez de entregar como listos los
  // fijos del mes anterior (o la lista vacía de un mes sin generar).
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const key = `${uid ?? ''}|${month}`;

  useEffect(() => {
    if (!uid) return;
    const unsubscribe = subscribeFixedMonthly(uid, month, (data) => {
      setItems(data);
      setLoadedKey(`${uid}|${month}`);
    });
    return unsubscribe;
  }, [uid, month]);

  return { items, loading: loadedKey !== key };
}
