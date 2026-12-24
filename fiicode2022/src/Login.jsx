import { api } from "./api.js";
import Logo from "./Components/Logo.jsx";
import Form from "./Form.jsx";
import "./Login.css";

// The sign up and login screen of 2022. In the demo every account is fake: the fields
// cannot be changed, and nothing from them is sent.
const Fake = ({ label, value }) => <input type="text" value={value} aria-label={label} readOnly />;

function LoginPage({ act, onUser, notice }) {
  const enter = (as) => () => act(() => api("POST", "/guest", { as }), (data) => onUser(data.user, as));
  return (
    <div className="login-body">
      <p className="brand"><Logo />Primăria<b>Iași</b> | Demo app</p>
      <div className="main-log">
        <input type="checkbox" id="chk" aria-hidden="true" />
        <div className="signup">
          <Form onSubmit={enter("citizen")}>
            <label htmlFor="chk">Sign up</label>
            <Fake label="User name" value="anonymous_citizen" />
            <Fake label="Email" value="citizen@demo.invalid" />
            <Fake label="Password" value="••••••••" />
            <button>Sign up</button>
          </Form>
        </div>
        <div className="login">
          <Form onSubmit={enter("hall")}>
            <label htmlFor="chk">Login</label>
            <Fake label="Town hall email" value="townhall@demo.invalid" />
            <Fake label="Town hall password" value="••••••••" />
            <button>Login</button>
          </Form>
        </div>
      </div>
      <div className="below">
        {notice && <p role="status">{notice}</p>}
        <p>All accounts are fake and anonymous. Sign up makes a citizen, Login opens the town hall.</p>
        <p><a href="#/">Back to the posts</a></p>
      </div>
    </div>
  );
}

export default LoginPage;
