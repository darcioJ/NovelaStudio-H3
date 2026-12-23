import { mediaUrl } from "../services/api";
import type { Entidade, ReferenciaEscolhida } from "../types";

export function referencePreview(reference: ReferenciaEscolhida, cast: Entidade[], locations: Entidade[]) {
  if (reference.tipo === "elenco") {
    const entity = cast.find((item) => item.id === reference.id);
    const photos = entity?.fotos as Record<string, string> | undefined;
    const path = photos?.[reference.angulo || "close"] || Object.values(photos || {})[0];
    return path ? mediaUrl(path) : "";
  }
  const entity = locations.find((item) => item.id === reference.id);
  const photos = entity?.fotos as string[] | undefined;
  const path = photos?.[reference.indice_foto || 0];
  return path ? mediaUrl(path) : "";
}
export function formatSeconds(value: number) {
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, "0")}${value % 1 ? `.${String(Math.round((value % 1) * 10))}` : ""}`;
}
export function resolutionDimensions(
  resolution: string,
  ratio: "16:9" | "9:16",
): [number, number] {
  const sizes: Record<string, [number, number]> = {
    "480p": [864, 480],
    "720p": [1280, 704],
    "1080p": [1920, 1088],
  };
  const dimensions = sizes[resolution] || sizes["720p"];
  return ratio === "9:16" ? [dimensions[1], dimensions[0]] : dimensions;
}
export function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Algo deu errado. Tente novamente.";
}


