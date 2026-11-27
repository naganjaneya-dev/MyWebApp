import { getRole } from "../utils/auth";

const stats = [
  { label: "Students", value: "—", color: "#3b82f6" },
  { label: "Teachers", value: "—", color: "#10b981" },
  { label: "Classes", value: "—", color: "#f59e0b" },
  { label: "Attendance Today", value: "—", color: "#8b5cf6" },
];

function Dashboard() {
  const role = getRole();

  return (
    <div style={styles.page}>
      <h1 style={styles.heading}>Dashboard</h1>
      <p style={styles.sub}>Welcome back — logged in as <strong>{role}</strong></p>

      <div style={styles.grid}>
        {stats.map((s) => (
          <div key={s.label} style={{ ...styles.card, borderTop: `4px solid ${s.color}` }}>
            <div style={{ ...styles.value, color: s.color }}>{s.value}</div>
            <div style={styles.label}>{s.label}</div>
          </div>
        ))}
      </div>

      <div style={styles.notice}>
        <p>Domain features (students, classes, attendance) are coming in the next phase.</p>
      </div>
    </div>
  );
}

const styles = {
  page: { padding: "32px 24px", maxWidth: "960px", margin: "0 auto" },
  heading: { margin: "0 0 4px", fontSize: "1.6rem", color: "#1e293b" },
  sub: { color: "#64748b", marginBottom: "32px" },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
    gap: "20px",
    marginBottom: "32px",
  },
  card: {
    background: "white",
    borderRadius: "10px",
    padding: "24px 20px",
    boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
  },
  value: { fontSize: "2rem", fontWeight: "700", marginBottom: "6px" },
  label: { fontSize: "0.9rem", color: "#64748b" },
  notice: {
    background: "#f1f5f9",
    borderRadius: "8px",
    padding: "16px 20px",
    color: "#475569",
    fontSize: "0.9rem",
  },
};

export default Dashboard;
