import { useContext } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AuthContext } from "../context/AuthContext";
import { getRole } from "../utils/auth";

function Navbar() {
  const { token, logout } = useContext(AuthContext);
  const navigate = useNavigate();
  const role = getRole();

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  if (!token) return null;

  return (
    <nav style={styles.nav}>
      <span style={styles.brand}>School Management</span>
      <div style={styles.links}>
        <Link style={styles.link} to="/dashboard">Dashboard</Link>
        {role === "Admin" && (
          <Link style={styles.link} to="/users">Users</Link>
        )}
      </div>
      <div style={styles.right}>
        <span style={styles.role}>{role}</span>
        <button style={styles.button} onClick={handleLogout}>Logout</button>
      </div>
    </nav>
  );
}

const styles = {
  nav: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "12px 24px",
    background: "#1e293b",
    color: "#f1f5f9",
  },
  brand: { fontWeight: "bold", fontSize: "1.1rem" },
  links: { display: "flex", gap: "20px" },
  link: { color: "#94a3b8", textDecoration: "none", fontSize: "0.95rem" },
  right: { display: "flex", alignItems: "center", gap: "14px" },
  role: {
    fontSize: "0.8rem",
    background: "#334155",
    padding: "3px 10px",
    borderRadius: "12px",
    color: "#cbd5e1",
  },
  button: {
    background: "#ef4444",
    color: "white",
    border: "none",
    padding: "6px 14px",
    borderRadius: "6px",
    cursor: "pointer",
    fontSize: "0.85rem",
  },
};

export default Navbar;
