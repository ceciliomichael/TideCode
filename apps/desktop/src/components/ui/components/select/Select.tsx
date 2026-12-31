"use client";
import {
  useId,
  useRef,
  useState,
  type ChangeEventHandler,
  type FormEventHandler,
} from "react";
import {
  Dropdown,
  type DropdownOption,
  type DropdownProps,
} from "../dropdown/Dropdown";
import { useControllableState } from "../../utilities/useControllableState";
import { useFormReset } from "../../utilities/useFormReset";
import { useMergedRef } from "../../utilities/useMergedRef";
import s from "./Select.module.css";

export type SelectOption = DropdownOption;

export interface SelectProps extends Omit<DropdownProps, "onInvalid"> {
  required?: boolean;
  autoComplete?: string;
  onChange?: ChangeEventHandler<HTMLSelectElement>;
  onInvalid?: FormEventHandler<HTMLSelectElement>;
}

export function Select({
  value: controlled,
  defaultValue,
  options,
  placeholder,
  onChange,
  onValueChange,
  onInvalid,
  required,
  name,
  form,
  disabled,
  autoComplete,
  ref,
  ...props
}: SelectProps) {
  const initial = useRef(
    defaultValue ??
      (placeholder !== undefined
        ? ""
        : (options.find((option) => !option.disabled)?.value ?? "")),
  );
  const [value, setValue, reset] = useControllableState(
    controlled,
    initial.current,
    onValueChange,
  );
  const trigger = useRef<HTMLButtonElement>(null);
  const native = useRef<HTMLSelectElement>(null);
  const mergedRef = useMergedRef(trigger, ref);
  const errorId = useId();
  const [validationMessage, setValidationMessage] = useState("");
  const selected = options.find((option) => option.value === value);
  const nativeValue = selected ? value : "";
  const error = !disabled && required && !nativeValue ? validationMessage : "";

  useFormReset(
    trigger,
    () => {
      reset();
      setValidationMessage("");
      if (native.current) {
        const next = controlled ?? initial.current;
        native.current.value = options.some((option) => option.value === next)
          ? next
          : "";
      }
    },
    form,
  );

  function change(next: string) {
    const field = native.current;
    if (!field || field.value === next) return;
    field.value = next;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }

  return (
    <div className={s.wrap}>
      <Dropdown
        {...props}
        ref={mergedRef}
        role="combobox"
        aria-required={required || undefined}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={
          [props["aria-describedby"], error ? errorId : undefined]
            .filter(Boolean)
            .join(" ") || undefined
        }
        value={nativeValue}
        options={options}
        placeholder={placeholder}
        onValueChange={change}
        form={form}
        disabled={disabled}
      />
      <select
        ref={native}
        className={s.native}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        name={name}
        form={form}
        required={required}
        disabled={disabled}
        autoComplete={autoComplete}
        value={nativeValue}
        onChange={(event) => {
          onChange?.(event);
          setValue(event.currentTarget.value);
          if (event.currentTarget.validity.valid) setValidationMessage("");
        }}
        onInvalid={(event) => {
          onInvalid?.(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          const field = event.currentTarget;
          setValidationMessage(field.validationMessage);
          const firstInvalid =
            field.form &&
            Array.from(field.form.elements).find(
              (element) =>
                (element instanceof HTMLInputElement ||
                  element instanceof HTMLSelectElement ||
                  element instanceof HTMLTextAreaElement) &&
                element.willValidate &&
                !element.validity.valid,
            );
          if (!firstInvalid || firstInvalid === field) trigger.current?.focus();
        }}
      >
        {!options.some((option) => option.value === "") && (
          <option value="" disabled>
            {placeholder ?? "Select option"}
          </option>
        )}
        {options.map((option) => (
          <option
            key={option.value}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </option>
        ))}
      </select>
      {error && (
        <small id={errorId} role="alert" className={s.error}>
          {error}
        </small>
      )}
    </div>
  );
}
