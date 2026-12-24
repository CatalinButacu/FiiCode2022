import { createRoot } from "react-dom/client";
import "./jquery-global.js";
import "bootstrap/dist/js/bootstrap.min.js";
import "bootstrap/dist/css/bootstrap.min.css";
import "font-awesome/css/font-awesome.min.css";
import "material-icons/iconfont/filled.css";
import "./index.css";
import Navbar from "./Components/Navbar.jsx";

createRoot(document.getElementById("root")).render(<Navbar />);
