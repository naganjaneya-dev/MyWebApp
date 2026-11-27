import { useState, useEffect } from 'react'
import './App.css'

const API_URL = 'http://localhost:8000'

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('token') || '')
  const [role, setRole] = useState(localStorage.getItem('role') || '')
  const [userEmail, setUserEmail] = useState(localStorage.getItem('userEmail') || '')
  const [view, setView] = useState('login') // 'login', 'register', 'dashboard'
  const [tab, setTab] = useState('courses') // 'courses', 'users'

  // Auth form state
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [regRole, setRegRole] = useState('Student')
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  // Data state
  const [courses, setCourses] = useState([])
  const [users, setUsers] = useState([])
  const [newCourseTitle, setNewCourseTitle] = useState('')
  const [newCourseDesc, setNewCourseDesc] = useState('')

  useEffect(() => {
    if (token) {
      setView('dashboard')
      fetchCourses()
      if (role === 'Admin') {
        fetchUsers()
      }
    }
  }, [token, role])

  const handleLogin = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Login failed')

      localStorage.setItem('token', data.access_token)
      localStorage.setItem('role', data.role)
      localStorage.setItem('userEmail', email)
      setToken(data.access_token)
      setRole(data.role)
      setUserEmail(email)
      setView('dashboard')
    } catch (err) {
      setError(err.message)
    }
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    setError('')
    setSuccessMsg('')
    try {
      const res = await fetch(`${API_URL}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, role: regRole })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Registration failed')

      setSuccessMsg('Registration successful! Please login.')
      setView('login')
    } catch (err) {
      setError(err.message)
    }
  }

  const handleLogout = () => {
    localStorage.clear()
    setToken('')
    setRole('')
    setUserEmail('')
    setView('login')
  }

  const fetchCourses = async () => {
    try {
      const res = await fetch(`${API_URL}/courses/`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok) {
        const data = await res.json()
        setCourses(data)
      }
    } catch (err) {
      console.error(err)
    }
  }

  const fetchUsers = async () => {
    try {
      const res = await fetch(`${API_URL}/users/`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok) {
        const data = await res.json()
        setUsers(data)
      }
    } catch (err) {
      console.error(err)
    }
  }

  const handleCreateCourse = async (e) => {
    e.preventDefault()
    try {
      const res = await fetch(`${API_URL}/courses/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ title: newCourseTitle, description: newCourseDesc })
      })
      if (res.ok) {
        setNewCourseTitle('')
        setNewCourseDesc('')
        fetchCourses()
      } else {
        const data = await res.json()
        alert(data.detail || 'Failed to create course')
      }
    } catch (err) {
      console.error(err)
    }
  }

  const handleDeleteCourse = async (id) => {
    if (!confirm('Are you sure you want to delete this course?')) return
    try {
      const res = await fetch(`${API_URL}/courses/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok || res.status === 204) {
        fetchCourses()
      } else {
        alert('Failed to delete course')
      }
    } catch (err) {
      console.error(err)
    }
  }

  const handleDeleteUser = async (id) => {
    if (!confirm('Are you sure you want to delete this user?')) return
    try {
      const res = await fetch(`${API_URL}/users/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok || res.status === 204) {
        fetchUsers()
      } else {
        alert('Failed to delete user')
      }
    } catch (err) {
      console.error(err)
    }
  }

  if (view === 'login') {
    return (
      <div className="auth-container" style={styles.authContainer}>
        <div className="auth-card" style={styles.card}>
          <h2>School Management System</h2>
          <h3>Login</h3>
          {error && <p style={styles.error}>{error}</p>}
          {successMsg && <p style={styles.success}>{successMsg}</p>}
          <form onSubmit={handleLogin} style={styles.form}>
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              style={styles.input}
            />
            <input
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={styles.input}
            />
            <button type="submit" style={styles.button}>Login</button>
          </form>
          <p style={styles.switchText}>
            Don't have an account?{' '}
            <span onClick={() => { setView('register'); setError(''); }} style={styles.link}>
              Register here
            </span>
          </p>
        </div>
      </div>
    )
  }

  if (view === 'register') {
    return (
      <div className="auth-container" style={styles.authContainer}>
        <div className="auth-card" style={styles.card}>
          <h2>School Management System</h2>
          <h3>Register</h3>
          {error && <p style={styles.error}>{error}</p>}
          <form onSubmit={handleRegister} style={styles.form}>
            <input
              type="text"
              placeholder="Full Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              style={styles.input}
            />
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              style={styles.input}
            />
            <input
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={styles.input}
            />
            <select
              value={regRole}
              onChange={(e) => setRegRole(e.target.value)}
              style={styles.input}
            >
              <option value="Student">Student</option>
              <option value="Teacher">Teacher</option>
              <option value="Admin">Admin</option>
            </select>
            <button type="submit" style={styles.button}>Register</button>
          </form>
          <p style={styles.switchText}>
            Already have an account?{' '}
            <span onClick={() => { setView('login'); setError(''); }} style={styles.link}>
              Login here
            </span>
          </p>
        </div>
      </div>
    )
  }

  return (
    <div style={styles.dashboard}>
      <header style={styles.header}>
        <div>
          <h2>School Management Dashboard</h2>
          <p style={{ margin: 0, fontSize: '14px', color: '#666' }}>
            Logged in as: <strong>{userEmail}</strong> ({role})
          </p>
        </div>
        <button onClick={handleLogout} style={styles.logoutBtn}>Logout</button>
      </header>

      <nav style={styles.nav}>
        <button
          onClick={() => setTab('courses')}
          style={{ ...styles.navBtn, ...(tab === 'courses' ? styles.activeNavBtn : {}) }}
        >
          Courses
        </button>
        {role === 'Admin' && (
          <button
            onClick={() => setTab('users')}
            style={{ ...styles.navBtn, ...(tab === 'users' ? styles.activeNavBtn : {}) }}
          >
            Manage Users
          </button>
        )}
      </nav>

      <main style={styles.main}>
        {tab === 'courses' && (
          <div>
            <h3>Courses</h3>
            {(role === 'Admin' || role === 'Teacher') && (
              <form onSubmit={handleCreateCourse} style={styles.inlineForm}>
                <h4>Create New Course</h4>
                <input
                  type="text"
                  placeholder="Course Title"
                  value={newCourseTitle}
                  onChange={(e) => setNewCourseTitle(e.target.value)}
                  required
                  style={styles.input}
                />
                <input
                  type="text"
                  placeholder="Description"
                  value={newCourseDesc}
                  onChange={(e) => setNewCourseDesc(e.target.value)}
                  style={styles.input}
                />
                <button type="submit" style={styles.button}>Add Course</button>
              </form>
            )}

            <div style={styles.grid}>
              {courses.map((course) => (
                <div key={course.id} style={styles.courseCard}>
                  <h4>{course.title}</h4>
                  <p>{course.description || 'No description provided.'}</p>
                  {role === 'Admin' && (
                    <button
                      onClick={() => handleDeleteCourse(course.id)}
                      style={styles.deleteBtn}
                    >
                      Delete
                    </button>
                  )}
                </div>
              ))}
              {courses.length === 0 && <p>No courses found.</p>}
            </div>
          </div>
        )}

        {tab === 'users' && role === 'Admin' && (
          <div>
            <h3>User Management</h3>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>ID</th>
                  <th style={styles.th}>Name</th>
                  <th style={styles.th}>Email</th>
                  <th style={styles.th}>Role</th>
                  <th style={styles.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td style={styles.td}>{u.id}</td>
                    <td style={styles.td}>{u.name}</td>
                    <td style={styles.td}>{u.email}</td>
                    <td style={styles.td}>{u.role}</td>
                    <td style={styles.td}>
                      {u.email !== userEmail && (
                        <button
                          onClick={() => handleDeleteUser(u.id)}
                          style={styles.deleteBtn}
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  )
}

const styles = {
  authContainer: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    height: '100vh',
    backgroundColor: '#f5f5f5',
  },
  card: {
    background: '#ffffff',
    padding: '40px',
    borderRadius: '8px',
    boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
    width: '350px',
    textAlign: 'center',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '15px',
    marginTop: '20px',
  },
  inlineForm: {
    background: '#fff',
    padding: '20px',
    borderRadius: '6px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
    marginBottom: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    maxWidth: '400px',
  },
  input: {
    padding: '10px',
    borderRadius: '4px',
    border: '1px solid #ccc',
    fontSize: '14px',
  },
  button: {
    padding: '10px',
    borderRadius: '4px',
    border: 'none',
    backgroundColor: '#1976d2',
    color: '#fff',
    fontWeight: 'bold',
    cursor: 'pointer',
  },
  error: {
    color: '#d32f2f',
    fontSize: '14px',
    margin: '5px 0',
  },
  success: {
    color: '#2e7d32',
    fontSize: '14px',
    margin: '5px 0',
  },
  switchText: {
    marginTop: '15px',
    fontSize: '14px',
  },
  link: {
    color: '#1976d2',
    cursor: 'pointer',
    textDecoration: 'underline',
  },
  dashboard: {
    fontFamily: 'Arial, sans-serif',
    minHeight: '100vh',
    backgroundColor: '#f9f9f9',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '20px 40px',
    backgroundColor: '#fff',
    borderBottom: '1px solid #e0e0e0',
  },
  logoutBtn: {
    padding: '8px 16px',
    backgroundColor: '#d32f2f',
    color: '#fff',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
  },
  nav: {
    display: 'flex',
    gap: '10px',
    padding: '15px 40px',
    backgroundColor: '#fff',
    borderBottom: '1px solid #e0e0e0',
  },
  navBtn: {
    padding: '8px 16px',
    backgroundColor: '#e0e0e0',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    fontWeight: 'bold',
  },
  activeNavBtn: {
    backgroundColor: '#1976d2',
    color: '#fff',
  },
  main: {
    padding: '30px 40px',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: '20px',
    marginTop: '20px',
  },
  courseCard: {
    background: '#fff',
    padding: '20px',
    borderRadius: '6px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
  },
  deleteBtn: {
    marginTop: '15px',
    padding: '6px 12px',
    backgroundColor: '#d32f2f',
    color: '#fff',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    alignSelf: 'flex-start',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    background: '#fff',
    boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
    borderRadius: '6px',
    overflow: 'hidden',
    marginTop: '20px',
  },
  th: {
    backgroundColor: '#f1f1f1',
    padding: '12px',
    textAlign: 'left',
    borderBottom: '1px solid #ddd',
  },
  td: {
    padding: '12px',
    borderBottom: '1px solid #ddd',
  },
}
