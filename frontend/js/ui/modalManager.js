/** Modal reutilizable sobre <dialog>. Resuelve con el `value` del botón pulsado (false si se cierra con Esc). */
export function openModal({ title, description = '', body, actions, actionsClass = '' }) {
  return new Promise(resolve => {
    const d = document.getElementById('modal');
    let result = false;
    d.querySelector('.modal-title').textContent = title;
    body.classList.add('modal-content');
    const modalBody = d.querySelector('.modal-body');
    modalBody.replaceChildren();
    if (description) {
      const summary = document.createElement('p');
      summary.className = 'modal-description';
      summary.textContent = description;
      modalBody.append(summary);
    }
    modalBody.append(body);
    const actionsContainer = d.querySelector('.modal-actions');
    actionsContainer.className = `modal-actions${actionsClass ? ` ${actionsClass}` : ''}`;
    actionsContainer.replaceChildren(...actions.map(a => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn${a.primary ? ' btn-primary' : ''}${a.cancel ? ' modal-action-cancel' : ''}`;
      btn.autofocus = Boolean(a.autofocus);
      if (a.icon) {
        const icon = document.createElement('span');
        icon.className = 'material-symbols-rounded modal-action-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = a.icon;
        btn.append(icon);
      }
      if (a.description) {
        const copy = document.createElement('span');
        copy.className = 'modal-action-copy';
        const title = document.createElement('strong');
        title.className = 'modal-action-title';
        title.textContent = a.label;
        const detail = document.createElement('span');
        detail.className = 'modal-action-description';
        detail.textContent = a.description;
        copy.append(title, detail);
        btn.append(copy);
      } else {
        btn.textContent = a.label;
      }
      btn.onclick = () => { result = a.value; d.close(); };
      return btn;
    }));
    d.onclose = () => resolve(result);
    d.showModal();
  });
}
