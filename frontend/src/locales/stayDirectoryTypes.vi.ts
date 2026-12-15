/**
 * Vietnamese names of the three directory types of the suspension / discontinuation register, as the Directories screen
 * lists them. The keys are the type codes the server stores in `Directory.type` (wire format).
 */
export const stayDirectoryTypes = {
  STAY_FILE_STATUS: 'Tình trạng hồ sơ',
  STAY_RESOLUTION_RESULT: 'Kết quả giải quyết của sổ',
  STAY_REVIEW_CONCLUSION: 'Kết luận rà soát',
} as const;
