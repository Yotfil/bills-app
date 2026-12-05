import { useSessionStore } from '../../store/sessionStore';
import { useUserSettings } from './useUserSettings';
import { setAntojoMaxPerPurchase } from '../../data/userRepository';
import { DEFAULT_ANTOJO_MAX, resolveAntojoCap } from '../../domain/antojo';

// Tope POR COMPRA para sugerir "antojo" al anotar (CLAUDE.md §16.1). Vive en los ajustes del usuario,
// así que es el mismo en el celular y en el computador. Mientras los ajustes cargan vale el de por
// defecto. No confundir con `useHormigaCap`, el tope MENSUAL de gasto en antojos.
export function useAntojoCap() {
  const uid = useSessionStore((s) => s.user?.uid);
  const { settings } = useUserSettings();
  const cap = resolveAntojoCap(settings?.antojoMaxPerPurchase);

  /**
   * Guarda un tope nuevo o, con null, vuelve al de por defecto. La promesa se cumple cuando el servidor
   * lo confirma; el valor ya se ve en el dispositivo antes (la caché de Firestore avisa al instante).
   */
  const setCap = (value: number | null): Promise<void> => {
    if (!uid) return Promise.resolve();
    return setAntojoMaxPerPurchase(uid, value);
  };

  return { cap, isCustom: cap !== DEFAULT_ANTOJO_MAX, setCap };
}
