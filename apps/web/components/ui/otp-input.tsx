'use client'

import type { OtpInputProps } from '@orbit/shared/contracts/forms'
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'

export function OtpInput({
  label,
  value,
  onChange,
  onComplete,
  onBlur,
  focusRequest,
  error,
  hint,
  disabled = false,
  autoFocus = true,
  length = 6,
  id,
  name = 'verificationCode',
}: Readonly<OtpInputProps>) {
  const descriptionId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)
  const digits = value.slice(0, length).split('')
  const activeIndex = Math.min(value.length, length - 1)

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value.replace(/\D/g, '').slice(0, length)
    onChange(nextValue)
    if (nextValue.length === length) onComplete?.(nextValue)
  }

  useEffect(() => {
    if (focusRequest === undefined && error) inputRef.current?.focus()
  }, [error, focusRequest])

  useEffect(() => {
    if (focusRequest) inputRef.current?.focus()
  }, [focusRequest])

  return (
    <div className="flex flex-col gap-2" data-error={error ? '' : undefined}>
      <div className={`k-code relative${error ? ' k-bad' : ''}`}>
        <input
          ref={inputRef}
          id={id}
          name={name}
          value={value}
          onChange={handleChange}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); onBlur?.() }}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? descriptionId : undefined}
          disabled={disabled}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          spellCheck={false}
          className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
        />
        {Array.from({ length }, (_, index) => (
          <span
            key={index}
            aria-hidden="true"
            data-otp-cell=""
            data-error={error ? '' : undefined}
            data-active={focused && !disabled && index === activeIndex ? '' : undefined}
            className={`k-digit${focused && !disabled && index === activeIndex ? ' k-now' : ''}`}
          >
            {digits[index] ?? ''}
          </span>
        ))}
      </div>
      {error || hint ? (
        <span
          id={descriptionId}
          role={error ? 'alert' : undefined}
          className={error ? 'k-err' : 'k-cap'}
        >
          {error ?? hint}
        </span>
      ) : null}
    </div>
  )
}
