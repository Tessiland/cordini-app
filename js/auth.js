import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

export function initAuth(auth, onLogin, onLogout) {
  const loginScreen      = document.getElementById('login-screen');
  const appEl            = document.getElementById('app');
  const loginForm        = document.getElementById('login-form');
  const loginError       = document.getElementById('login-error');
  const userEmailDisplay = document.getElementById('user-email-display');
  const logoutBtn        = document.getElementById('logout-btn');

  // Chi esce lascia la pagina pulita: se dopo entra un altro sullo stesso computer, i movimenti portano la SUA firma.
  // Senza ricaricare, l'app restava avviata col primo utente (app.js parte una volta sola) e firmava tutto col suo nome.
  let entrato = false;
  onAuthStateChanged(auth, user => {
    if (!user && entrato) { location.reload(); return; }   // «Esci», anche fatto da un'altra scheda
    if (user) {
      entrato = true;
      loginForm.password.value = '';   // la password non resta scritta nella pagina dopo l'accesso (lotto B)
      loginScreen.classList.add('hidden');
      appEl.classList.remove('hidden');
      userEmailDisplay.textContent = user.email;
      onLogin(user);
    } else {
      loginScreen.classList.remove('hidden');
      appEl.classList.add('hidden');
      userEmailDisplay.textContent = '';
      if (onLogout) onLogout();
    }
  });

  loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    loginError.textContent = '';
    try {
      await signInWithEmailAndPassword(auth, loginForm.email.value, loginForm.password.value);
    } catch {
      loginError.textContent = 'Email o password non corretti.';
    }
  });

  logoutBtn.addEventListener('click', () => signOut(auth));
}
