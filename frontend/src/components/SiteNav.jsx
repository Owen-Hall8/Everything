
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function SiteNav() {
  const { user, isLoggedIn, logout, authLoading } = useAuth();

  return (
    <nav className="navbar">
      <Link to="/" className="logo">
        EVERYTHING.
      </Link>

      <div className="nav-links">
        <Link to="/">Home</Link>
        <Link to="/explore">Explore</Link>

        {isLoggedIn && (
          <>
            <Link to="/people">People</Link>
            <Link to="/import">Import</Link>
            {user && (
              <Link to={`/users/${encodeURIComponent(user.username)}`}>
                Profile
              </Link>
            )}
          </>
        )}
      </div>

      <div className="nav-actions">
        {!authLoading && (
          isLoggedIn ? (
            <>
              <span className="nav-username">
                Hi, {user?.username}
              </span>

              <button className="add-button" onClick={logout}>
                Log Out
              </button>

              <Link to="/add" className="add-button">
                + Add Rating
              </Link>
            </>
          ) : (
            <>
              <Link to="/login" className="login-button">
                Log In
              </Link>

              <Link to="/register" className="add-button">
                Sign Up
              </Link>
            </>
          )
        )}
      </div>
    </nav>
  );
}

export default SiteNav;
