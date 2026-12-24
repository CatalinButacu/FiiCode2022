import { createRoot } from "react-dom/client";
import "@fontsource/jost/latin-400.css";
import "@fontsource/jost/latin-700.css";
import "bootstrap/dist/css/bootstrap.min.css";
import "font-awesome/css/font-awesome.min.css";
import App from "./App.jsx";
import "./style.css";

createRoot(document.getElementById("root")).render(<App />);
