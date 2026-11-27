import { Navigate }
from "react-router-dom";

import { getRole }
from "../utils/auth";

function RoleGuard(
{
  roles,
  children
})
{

  const role = getRole();

  if (
      !roles.includes(role)
  )
  {
      return (
        <Navigate
          to="/dashboard"
        />
      );
  }

  return children;
}

export default RoleGuard;