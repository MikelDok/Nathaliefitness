// Tipos de aviso push y sus interruptores (tabla push_muted, 0034). Los usan
// las pantallas (components/PushPrefs.tsx) y el servidor. Al añadir un tipo,
// ampliar también el check de push_muted con una migración.

export type PushKind =
  | "chat"
  | "dieta" | "entreno" | "respuesta" | "cita" | "revision"  // solo clienta
  | "cumple"
  | "checkin" | "alta" | "cuotas";                           // solo coach

type Option = { kind: PushKind; label: string };

export const CLIENT_KINDS: Option[] = [
  { kind: "chat", label: "Mensajes de tu entrenadora" },
  { kind: "dieta", label: "Nueva dieta" },
  { kind: "entreno", label: "Nuevo entreno" },
  { kind: "respuesta", label: "Respuesta a tu revisión semanal" },
  { kind: "cita", label: "Citas nuevas" },
  { kind: "revision", label: "Recordatorio de peso y medidas" },
  { kind: "cumple", label: "Felicitación de cumpleaños" },
];

export const COACH_KINDS: Option[] = [
  { kind: "chat", label: "Mensajes de tus clientas" },
  { kind: "checkin", label: "Revisiones semanales enviadas" },
  { kind: "alta", label: "Clientas nuevas" },
  { kind: "cumple", label: "Cumpleaños de tus clientas" },
  { kind: "cuotas", label: "Cuotas vencidas o que vencen hoy" },
];
