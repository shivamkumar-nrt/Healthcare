const DEFAULT_VISIBLE_DOCTOR_LIMIT = 10;

type DoctorIdentity = {
  doctorId: string;
};

function dedupeDoctorIds(doctorIds: string[]) {
  return doctorIds.filter(
    (doctorId, index) => doctorIds.indexOf(doctorId) === index,
  );
}

export function getDefaultVisibleDoctorIds<TDoctor extends DoctorIdentity>(
  doctors: TDoctor[],
  limit = DEFAULT_VISIBLE_DOCTOR_LIMIT,
) {
  return doctors.slice(0, limit).map((doctor) => doctor.doctorId);
}

export function sanitizeVisibleDoctorIds<TDoctor extends DoctorIdentity>(
  doctors: TDoctor[],
  visibleDoctorIds: string[],
) {
  const availableDoctorIds = new Set(doctors.map((doctor) => doctor.doctorId));

  return dedupeDoctorIds(visibleDoctorIds).filter((doctorId) =>
    availableDoctorIds.has(doctorId),
  );
}

export function buildVisibleDoctorIds<TDoctor extends DoctorIdentity>(
  doctors: TDoctor[],
  visibleDoctorIds: string[],
  limit = DEFAULT_VISIBLE_DOCTOR_LIMIT,
) {
  const sanitizedVisibleDoctorIds = new Set(
    sanitizeVisibleDoctorIds(doctors, visibleDoctorIds),
  );

  if (sanitizedVisibleDoctorIds.size === 0) {
    return getDefaultVisibleDoctorIds(doctors, limit);
  }

  return doctors
    .filter((doctor) => sanitizedVisibleDoctorIds.has(doctor.doctorId))
    .map((doctor) => doctor.doctorId);
}

export { DEFAULT_VISIBLE_DOCTOR_LIMIT };
