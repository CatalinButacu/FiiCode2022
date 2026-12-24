import { api, passwordKey } from "./api.js";
import Form from "./Form.jsx";
import "./Login.css";

// The sign up and login screen of 2022. It now creates real accounts.
function LoginPage({ places, act, onUser, notice }) {
  const enter = (create) => (fields) =>
    act(
      async () => {
        const key = await passwordKey(fields.name, fields.pswd);
        return api("POST", create ? "/register" : "/login", { name: fields.name, key, place: fields.place });
      },
      (data) => onUser(data.user),
    );
  const guest = (as) => act(() => api("POST", "/guest", { as }), (data) => onUser(data.user, as));
  return (
    <div className="login-body">
      <div className="main-log">
        <input type="checkbox" id="chk" aria-hidden="true" />
        <div className="signup">
          <Form onSubmit={enter(true)}>
            <label htmlFor="chk">Sign up</label>
            <input type="text" name="name" placeholder="User name" aria-label="New user name" autoComplete="username" pattern="[A-Za-z0-9_]{3,20}" title="3 to 20 letters, digits or _" required />
            <select name="place" aria-label="Your town" required defaultValue="">
              <option value="" disabled>Your town</option>
              {places.filter((place) => place.id !== 1).map((place) => (
                <option key={place.id} value={place.id}>{place.name}</option>
              ))}
            </select>
            <input type="password" name="pswd" placeholder="Password" aria-label="New password" autoComplete="new-password" minLength={10} required />
            <button>Sign up</button>
          </Form>
        </div>
        <div className="login">
          <Form onSubmit={enter(false)}>
            <label htmlFor="chk">Login</label>
            <input type="text" name="name" placeholder="User name" aria-label="User name" autoComplete="username" required />
            <input type="password" name="pswd" placeholder="Password" aria-label="Password" autoComplete="current-password" required />
            <button>Login</button>
          </Form>
        </div>
      </div>
      <div className="below">
        {notice && <p role="status">{notice}</p>}
        <p>Password: at least 10 characters. There is no email, so a lost password cannot be reset.</p>
        <button type="button" onClick={() => guest("citizen")}>Try as citizen</button>
        <button type="button" onClick={() => guest("hall")}>Try as town hall</button>
        <p><a href="#/">Back to the posts</a></p>
      </div>
    </div>
  );
}

export default LoginPage;
