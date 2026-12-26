import { useState } from 'react';

function Avatar({
  name,
  picture,
  email,
}: {
  name?: string;
  picture?: string;
  email: string;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);

  if (picture && !photoFailed) {
    return (
      <img
        src={picture}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setPhotoFailed(true)}
      />
    );
  }

  const initials = name
    ? name
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => Array.from(part)[0])
        .join('')
    : Array.from(email)[0];
  return initials?.toUpperCase();
}

export default Avatar;
