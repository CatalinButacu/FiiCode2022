/* JS - Navbar, from 2022. The menus now work without jQuery. */
import { useEffect, useState } from "react";
import avatar from "../Images/MaleAvatar.svg";
import Logo from "./Logo.jsx";
import "./Navbar.css";

function Dropdown({ label, items, children }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={`dropdown${open ? " open" : ""}`} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {children} {label} <b className="caret"></b>
      </button>
      <ul className="dropdown-menu">
        {items.map(([text, action]) => (
          <li key={text}>
            {typeof action === "string" ? (
              <a href={action} onClick={() => setOpen(false)}>{text}</a>
            ) : (
              <button type="button" onClick={() => { setOpen(false); action(); }}>{text}</button>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}

function Navbar({ hall, route, me, counts, onSearch, onSignOut }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [route]);

  const links = hall
    ? [["Home", ""], ["Residents", "residents"], ["In progress", "work"], ["Team", "team"], ["Reports", "reports"]]
    : [["Home", ""], ["In progress", "work"], ["Favourites", "favourites"], ["About", "about"]];
  const services = hall
    ? [["Citizen app", "./"], ...(me?.role === "admin" ? [["Places and admins", "#/places"]] : [])]
    : [["New post", "#/new"], ["Town hall panel", "./admin.html"]];
  const account = [["Profile", `#/u/${me?.name}`], ["Settings", "#/account"], ["Logout", onSignOut]];

  return (
    <nav className="navbar navbar-default">
      <div className="navbar-header">
        <a className="navbar-brand" href="#/"><Logo />Primăria<b>Iași</b> <small>| Demo app</small></a>
        <button type="button" className="navbar-toggle" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="icon-bar"></span>
          <span className="icon-bar"></span>
          <span className="icon-bar"></span>
        </button>
      </div>
      <div className={`collapse navbar-collapse${open ? " in" : ""}`}>
        <ul className="nav navbar-nav">
          {links.map(([text, to]) => (
            <li key={text} className={route === to ? "active" : ""}>
              <a href={`#/${to}`}>
                {text}
                {counts?.[to] > 0 && <span className="label label-danger">{counts[to]}</span>}
              </a>
            </li>
          ))}
          <Dropdown label="Services" items={services} />
        </ul>
        <ul className="nav navbar-nav navbar-right">
          {!hall && (
            <li>
              <form className="navbar-form search-box" onSubmit={(e) => { e.preventDefault(); onSearch(new FormData(e.currentTarget).get("q")); }}>
                <input type="search" name="q" className="form-control" placeholder="Search Here..." aria-label="Search posts" maxLength={40} />
              </form>
            </li>
          )}
          {me ? (
            <Dropdown label={me.name} items={account}>
              <img src={avatar} className="avatar" alt="" />
            </Dropdown>
          ) : (
            <li><a href="#/login"><i className="fa fa-user-o"></i> Login</a></li>
          )}
        </ul>
      </div>
    </nav>
  );
}

export default Navbar;
