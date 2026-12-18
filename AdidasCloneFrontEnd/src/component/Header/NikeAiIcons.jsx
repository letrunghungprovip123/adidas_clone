import React from "react";

/**
 * Exact Nike Search magnifying glass with the signature 4-point AI sparkle
 * positioned at the upper-right of the lens (as seen on nike.com/vn header & search overlay).
 */
export const NikeSparkleSearchIcon = ({
  size = 22,
  className = "text-[#111111]",
}) => (
  <svg
    aria-hidden="true"
    focusable="false"
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    className={className}
  >
    {/* Magnifying glass circle (gapped at top-right for the AI sparkle) */}
    <path
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M15.7 11.75a5.75 5.75 0 1 1-4.65-6.65"
    />
    {/* Magnifying glass handle */}
    <path
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      d="M14.45 15.15l4.85 4.85"
    />
    {/* 4-point AI sparkle star at upper-right */}
    <path
      fill="currentColor"
      d="M16.75 2.4c.24 2.15.95 2.86 3.1 3.1-2.15.24-2.86.95-3.1 3.1-.24-2.15-.95-2.86-3.1-3.1 2.15-.24 2.86-.95 3.1-3.1Z"
    />
  </svg>
);

/**
 * Exact NikeAI dual 4-point sparkle mark (larger outlined 4-point star + smaller
 * companion sparkle at upper-right), used inside the Ask NikeAI neon orb and NikeAI panel header.
 */
export const NikeAiSparkleIcon = ({
  size = 20,
  className = "text-[#111111]",
}) => (
  <svg
    aria-hidden="true"
    focusable="false"
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    className={className}
  >
    {/* Primary 4-point outlined star */}
    <path
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
      d="M9.6 5.2c.55 3.85 1.95 5.25 5.8 5.8-3.85.55-5.25 1.95-5.8 5.8-.55-3.85-1.95-5.25-5.8-5.8 3.85-.55 5.25-1.95 5.8-5.8Z"
    />
    {/* Secondary smaller 4-point sparkle at upper-right */}
    <path
      fill="currentColor"
      d="M17.35 3.3c.24 1.65.82 2.23 2.47 2.47-1.65.24-2.23.82-2.47 2.47-.24-1.65-.82-2.23-2.47-2.47 1.65-.24 2.23-.82 2.47-2.47Z"
    />
  </svg>
);

/**
 * Official Nike Swoosh SVG matching MiddleHeader.
 */
export const NikeSwooshIcon = ({
  width = 64,
  height = 60,
  className = "text-[#111111]",
}) => (
  <svg
    aria-hidden="true"
    focusable="false"
    viewBox="0 0 24 24"
    role="img"
    width={width}
    height={height}
    fill="none"
    className={className}
  >
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
      clipRule="evenodd"
    />
  </svg>
);

/**
 * Crisp monochrome camera icon for NikeAI Visual Shoe Search (matches 1.65 stroke weight).
 */
export const NikeVisualSearchCameraIcon = ({
  size = 18,
  className = "text-[#111111]",
}) => (
  <svg
    aria-hidden="true"
    focusable="false"
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    className={className}
  >
    <path
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 8.75A2.75 2.75 0 0 1 6.75 6h1.35c.52 0 1-.27 1.27-.72l.48-.8A1.5 1.5 0 0 1 11.13 3.75h1.74a1.5 1.5 0 0 1 1.28.73l.48.8c.27.45.75.72 1.27.72h1.35A2.75 2.75 0 0 1 20 8.75v8.5A2.75 2.75 0 0 1 17.25 20H6.75A2.75 2.75 0 0 1 4 17.25v-8.5Z"
    />
    <circle
      cx="12"
      cy="13"
      r="3.25"
      stroke="currentColor"
      strokeWidth="1.65"
    />
    <circle cx="16.75" cy="9.25" r="0.85" fill="currentColor" />
  </svg>
);
