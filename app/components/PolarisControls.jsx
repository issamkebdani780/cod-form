/* eslint-disable react/prop-types */
// React 18 does not wire synthetic `onChange` events to Custom Elements like
// <s-select>, <s-switch>, or <s-checkbox>, and only stringifies attributes.
// These lightweight wrappers attach native DOM listeners and keep `.value` /
// `.checked` properties synchronized so every Polaris Web Component works
// reliably in React 18.
import { useEffect, useRef } from "react";

function useLatest(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  return ref;
}

function useCheckedElement(ref, checked, onChange) {
  const handlerRef = useLatest(onChange);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.checked = Boolean(checked);
  }, [ref, checked]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const listener = (event) => {
      handlerRef.current?.(Boolean(event.target?.checked ?? el.checked), event);
    };
    el.addEventListener("change", listener);
    return () => el.removeEventListener("change", listener);
  }, [ref, handlerRef]);
}

function useValueElement(ref, value, onChange, { listenInput = true } = {}) {
  const handlerRef = useLatest(onChange);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const next = value == null ? "" : String(value);
    if (el.value !== next) el.value = next;
  }, [ref, value]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const listener = (event) => {
      const val = event.target?.value ?? el.value ?? "";
      handlerRef.current?.(String(val), event);
    };
    if (listenInput) el.addEventListener("input", listener);
    el.addEventListener("change", listener);
    return () => {
      if (listenInput) el.removeEventListener("input", listener);
      el.removeEventListener("change", listener);
    };
  }, [ref, handlerRef, listenInput]);
}

export function PSwitch({ checked = false, onChange, disabled = false,...rest }) {
  const ref = useRef(null);
  useCheckedElement(ref, checked, onChange);
  return (
    <s-switch
      ref={ref}
      checked={checked ? true : undefined}
      disabled={disabled ? true : undefined}
      {...rest}
    />
  );
}

export function PCheckbox({ checked = false, onChange, disabled = false,...rest }) {
  const ref = useRef(null);
  useCheckedElement(ref, checked, onChange);
  return (
    <s-checkbox
      ref={ref}
      checked={checked ? true : undefined}
      disabled={disabled ? true : undefined}
      {...rest}
    />
  );
}

export function PSelect({ value = "", onChange, disabled = false,children, ...rest }) {
  const ref = useRef(null);
  useValueElement(ref, value, onChange, { listenInput: false });
  return (
    <s-select
      ref={ref}
      value={value == null ? "" : String(value)}
      disabled={disabled ? true : undefined}
      {...rest}
    >
      {children}
    </s-select>
  );
}

export function PTextField({ value = "", onChange, disabled = false,...rest }) {
  const ref = useRef(null);
  useValueElement(ref, value, onChange);
  return (
    <s-text-field
      ref={ref}
      value={value == null ? "" : String(value)}
      disabled={disabled ? true : undefined}
      {...rest}
    />
  );
}

export function PNumberField({ value = "", onChange, disabled = false,...rest }) {
  const ref = useRef(null);
  useValueElement(ref, value, onChange);
  return (
    <s-number-field
      ref={ref}
      value={value == null ? "" : String(value)}
      disabled={disabled ? true : undefined}
      {...rest}
    />
  );
}

export function PTextArea({ value = "", onChange, disabled = false,...rest }) {
  const ref = useRef(null);
  useValueElement(ref, value, onChange);
  return (
    <s-text-area
      ref={ref}
      value={value == null ? "" : String(value)}
      disabled={disabled ? true : undefined}
      {...rest}
    />
  );
}

export function PPasswordField({ value = "", onChange, disabled = false,...rest }) {
  const ref = useRef(null);
  useValueElement(ref, value, onChange);
  return (
    <s-password-field
      ref={ref}
      value={value == null ? "" : String(value)}
      disabled={disabled ? true : undefined}
      {...rest}
    />
  );
}

export function PUrlField({ value = "", onChange, disabled = false,...rest }) {
  const ref = useRef(null);
  useValueElement(ref, value, onChange);
  return (
    <s-url-field
      ref={ref}
      value={value == null ? "" : String(value)}
      disabled={disabled ? true : undefined}
      {...rest}
    />
  );
}

export function PColorField({ value = "#000000", onChange, disabled = false,...rest }) {
  const ref = useRef(null);
  useValueElement(ref, value, onChange);
  return (
    <s-color-field
      ref={ref}
      value={value == null ? "" : String(value)}
      disabled={disabled ? true : undefined}
      {...rest}
    />
  );
}

export function PSearchField({ value = "", onChange, disabled = false,...rest }) {
  const ref = useRef(null);
  useValueElement(ref, value, onChange);
  return (
    <s-search-field
      ref={ref}
      value={value == null ? "" : String(value)}
      disabled={disabled ? true : undefined}
      {...rest}
    />
  );
}
