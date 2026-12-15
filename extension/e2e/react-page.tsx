// Test page: a React-controlled form like the ones found on career sites.
import { createRoot } from "react-dom/client";
import { useState } from "react";

declare global { interface Window { submitted: number } }
window.submitted = 0;

function Form() {
  const [first, setFirst] = useState("");
  const [email, setEmail] = useState("");
  const [other, setOther] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); window.submitted++; }}>
      <label htmlFor="fn">Prénom</label>
      <input id="fn" value={first} onChange={(e) => setFirst(e.target.value)} />
      <input id="em" name="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input id="zz" name="quelle_couleur" value={other} onChange={(e) => setOther(e.target.value)} />
      <button id="send" type="submit">Envoyer</button>
      <p id="state">{JSON.stringify({ first, email })}</p>
      <button type="button" id="rerender" onClick={() => setOther(other + "x")}>re-render</button>
    </form>
  );
}
createRoot(document.getElementById("root")!).render(<Form />);
