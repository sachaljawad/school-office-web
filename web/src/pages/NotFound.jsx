import { Link, useLocation } from "react-router-dom";

export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <div className="card narrow center-text">
      <h1>Page not found</h1>
      <p className="muted">There is no page at <code>{pathname}</code>.</p>
      <Link className="btn primary" to="/">Go to the dashboard</Link>
    </div>
  );
}
