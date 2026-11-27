import { jwtDecode }
from "jwt-decode";

export const getRole = () => {

  const token =
    localStorage.getItem(
      "accessToken"
    );

  if (!token)
    return null;

  const decoded =
    jwtDecode(token);

  return decoded.role;
};