/** Texto para comparar y buscar: sin mayúsculas ni tildes (la ñ pasa a n). */
export const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
