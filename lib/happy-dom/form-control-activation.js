import { actuallyDisabled } from './form-disabled.js';
import { resetForm } from './form-reset.js';
import { invokePopover } from '../renderer/popovers.js';

// Click listeners may change type, disabledness, connectivity or form owner.
// Evaluate the submit/reset default action only after dispatch has completed.
export function activateFormControl(control, clicked = control) {
  if (actuallyDisabled(control)) return;
  const type = control.type;
  if (type === 'button') return invokePopover(control, clicked);
  if (type !== 'submit' && type !== 'reset' && type !== 'image') return;
  const form = control.form;
  if (!form) return invokePopover(control, clicked);
  if (type === 'reset') resetForm(form, {deferCustomReactions:true});
  else if (control.isConnected) form.requestSubmit(control);
}
