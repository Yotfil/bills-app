export interface MissedEntryBannerProps {
  onCatchUp: () => void; // "Anotar ›": pasar a anotar lo de ayer
  onDismiss: () => void; // "No gasté nada": no volver a avisar por ese día
}
