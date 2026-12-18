import React from 'react';

/**
 * Render-style headline reveal: each word sharpens from a blur while lifting into
 * place, one after another. Plain text when reduced motion is preferred (CSS).
 */
export default function BurnText({
  text,
  delay = 0,
  step = 70,
  className = '',
}: {
  text: string;
  delay?: number;
  step?: number;
  className?: string;
}) {
  const words = text.split(' ');
  return (
    <span className={className}>
      {words.map((w, i) => (
        <React.Fragment key={i}>
          <span className="rd-burn-word" style={{ animationDelay: `${delay + i * step}ms` }}>
            {w}
          </span>
          {i < words.length - 1 ? ' ' : null}
        </React.Fragment>
      ))}
    </span>
  );
}
