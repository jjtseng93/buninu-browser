import { actuallyDisabled } from './form-disabled.js';
import { resetForm } from './form-reset.js';
import { invokeButtonCommand } from './button-commands.js';
import { invokePopover } from '../renderer/popovers.js';

// Click listeners may change type, disabledness, connectivity or form owner.
// Evaluate the submit/reset default action only after dispatch has completed.
export function activateFormControl(control, clicked = control) {
  if (actuallyDisabled(control)) return;
  const type = control.type;
  if (type !== 'button' && type !== 'submit' && type !== 'reset' && type !== 'image') return;
  const form = type === 'button' ? null : control.form;
  if (!form) {
    if (control.localName === 'button' && invokeButtonCommand(control)) return;
    return invokePopover(control, clicked);
  }
  if (type === 'reset') resetForm(form, {deferCustomReactions:true});
  else if (control.isConnected) form.requestSubmit(control);
}
