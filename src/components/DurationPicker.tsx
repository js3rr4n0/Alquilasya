"use client";

import { DURATIONS, OFFERED_DURATIONS, type DurationKey } from "../lib/durations";
import { Segmented } from "./ui";

export function DurationPicker({
  value,
  onChange,
  available,
  tone = "light",
  size = "md",
  stretch,
  compact,
  className,
}: {
  value: DurationKey;
  onChange: (d: DurationKey) => void;
  /** Durations the listing offers; others are shown struck through. */
  available?: DurationKey[];
  tone?: "light" | "dark";
  size?: "sm" | "md" | "lg";
  stretch?: boolean;
  compact?: boolean;
  className?: string;
}) {
  return (
    <Segmented
      label="Duración del alquiler"
      value={value}
      onChange={onChange}
      tone={tone}
      size={size}
      stretch={stretch}
      className={className}
      // Solo 1 mes, 6 meses y 1 año; «1 día» y «1 semana» aparecen únicamente en la ficha
      // de un anuncio viejo que los ofrece (o si alguien llega con ese plazo en el enlace).
      options={DURATIONS.filter(
        (d) => OFFERED_DURATIONS.includes(d) || d.key === value || available?.includes(d.key),
      ).map((d) => ({
        value: d.key,
        label: compact ? d.short : d.label,
        disabled: available ? !available.includes(d.key) : false,
        title:
          available && !available.includes(d.key) ? `No se alquila por ${d.label}` : d.contract,
      }))}
    />
  );
}
