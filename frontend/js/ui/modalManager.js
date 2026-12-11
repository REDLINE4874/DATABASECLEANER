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
      btn.type = 'button'; btn.textContent = a.label;
      btn.className = a.primary ? 'btn btn-primary' : 'btn';
      btn.onclick = () => { result = a.value; d.close(); };
      return btn;
    }));
    d.onclose = () => resolve(result);
    d.showModal();
  });
}
