import { useEffect, useState } from "react";
import { getUsers, updateUser, deleteUser } from "../services/userService";
import Loader from "../components/Loader";

function UserList() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({ name: "", role: "" });

  const load = () => {
    getUsers()
      .then((data) => setUsers(data))
      .catch(() => setError("Failed to load users."))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const startEdit = (user) => {
    setEditingId(user.id);
    setEditForm({ name: user.name, role: user.role });
  };

  const cancelEdit = () => setEditingId(null);

  const saveEdit = async (id) => {
    try {
      await updateUser(id, editForm);
      setEditingId(null);
      setLoading(true);
      setError("");
      load();
    } catch {
      alert("Failed to update user.");
    }
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this user?")) return;
    try {
      await deleteUser(id);
      setLoading(true);
      setError("");
      load();
    } catch {
      alert("Failed to delete user.");
    }
  };

  if (loading) return <Loader />;
  if (error) return <p style={styles.error}>{error}</p>;

  return (
    <div style={styles.page}>
      <h1 style={styles.heading}>Users</h1>
      <p style={styles.sub}>{users.length} registered user{users.length !== 1 ? "s" : ""}</p>

      <div style={styles.tableWrap}>
        <table style={styles.table}>
          <thead>
            <tr style={styles.thead}>
              <th style={styles.th}>ID</th>
              <th style={styles.th}>Name</th>
              <th style={styles.th}>Email</th>
              <th style={styles.th}>Role</th>
              <th style={styles.th}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} style={styles.tr}>
                <td style={styles.td}>{u.id}</td>
                <td style={styles.td}>
                  {editingId === u.id ? (
                    <input
                      style={styles.input}
                      value={editForm.name}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    />
                  ) : u.name}
                </td>
                <td style={styles.td}>{u.email}</td>
                <td style={styles.td}>
                  {editingId === u.id ? (
                    <select
                      style={styles.input}
                      value={editForm.role}
                      onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                    >
                      <option>Student</option>
                      <option>Teacher</option>
                      <option>Admin</option>
                    </select>
                  ) : (
                    <span style={{ ...styles.badge, background: roleColor(u.role) }}>
                      {u.role}
                    </span>
                  )}
                </td>
                <td style={styles.td}>
                  {editingId === u.id ? (
                    <>
                      <button style={styles.btnSave} onClick={() => saveEdit(u.id)}>Save</button>
                      <button style={styles.btnCancel} onClick={cancelEdit}>Cancel</button>
                    </>
                  ) : (
                    <>
                      <button style={styles.btnEdit} onClick={() => startEdit(u)}>Edit</button>
                      <button style={styles.btnDelete} onClick={() => handleDelete(u.id)}>Delete</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const roleColor = (role) =>
  ({ Admin: "#dbeafe", Teacher: "#d1fae5", Student: "#fef9c3" }[role] || "#f1f5f9");

const styles = {
  page: { padding: "32px 24px", maxWidth: "960px", margin: "0 auto" },
  heading: { margin: "0 0 4px", fontSize: "1.6rem", color: "#1e293b" },
  sub: { color: "#64748b", marginBottom: "24px" },
  error: { color: "#b91c1c", padding: "16px" },
  tableWrap: { overflowX: "auto", borderRadius: "10px", boxShadow: "0 1px 4px rgba(0,0,0,0.08)" },
  table: { width: "100%", borderCollapse: "collapse", background: "white" },
  thead: { background: "#f8fafc" },
  th: { padding: "12px 16px", textAlign: "left", fontSize: "0.8rem", color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em" },
  tr: { borderBottom: "1px solid #f1f5f9" },
  td: { padding: "12px 16px", fontSize: "0.9rem", color: "#334155" },
  badge: { padding: "3px 10px", borderRadius: "12px", fontSize: "0.78rem", fontWeight: "600", color: "#334155" },
  input: { padding: "6px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "0.875rem", width: "100%" },
  btnEdit: { background: "#3b82f6", color: "white", border: "none", padding: "5px 12px", borderRadius: "5px", cursor: "pointer", marginRight: "6px", fontSize: "0.8rem" },
  btnDelete: { background: "#ef4444", color: "white", border: "none", padding: "5px 12px", borderRadius: "5px", cursor: "pointer", fontSize: "0.8rem" },
  btnSave: { background: "#10b981", color: "white", border: "none", padding: "5px 12px", borderRadius: "5px", cursor: "pointer", marginRight: "6px", fontSize: "0.8rem" },
  btnCancel: { background: "#94a3b8", color: "white", border: "none", padding: "5px 12px", borderRadius: "5px", cursor: "pointer", fontSize: "0.8rem" },
};

export default UserList;
