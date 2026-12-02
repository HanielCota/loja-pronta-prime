const coursesPath = '/sll/cursos';

export function isZeComplementaryPlatform(platform: string | undefined) {
  return platform === 'tiktok-shop' || platform === 'mercado-livre';
}

export function sllCoursePlatformHref(platform: string) {
  return isZeComplementaryPlatform(platform)
    ? `${coursesPath}?plataforma=${platform}`
    : coursesPath;
}
