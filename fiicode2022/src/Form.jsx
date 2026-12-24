import { useState } from "react";

// A form that gives its fields as an object and cannot be sent twice.
function Form({ onSubmit, children, className }) {
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    await onSubmit(Object.fromEntries(new FormData(form)), form);
    setBusy(false);
  };
  return (
    <form className={className} onSubmit={submit}>
      <fieldset disabled={busy}>{children}</fieldset>
    </form>
  );
}

export default Form;
