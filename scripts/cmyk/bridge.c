#include <lcms2.h>
#include <math.h>
#include <stdint.h>

#define PROFILE_LIMIT (128 * 1024)
#define COLOR_LIMIT 64

static unsigned char profile[PROFILE_LIMIT];
static double cmyk[4 * COLOR_LIMIT], rgb[3 * COLOR_LIMIT];

// The JS boundary verifies the full profile identity before calling convert.
uintptr_t profile_ptr(void) { return (uintptr_t)profile; }
uintptr_t input_ptr(void) { return (uintptr_t)cmyk; }
uintptr_t output_ptr(void) { return (uintptr_t)rgb; }
unsigned engine_version(void) { return cmsGetEncodedCMMversion(); }

int convert(unsigned size, unsigned intent, unsigned count) {
    if (size < 132 || size > PROFILE_LIMIT || intent > 1 || !count || count > COLOR_LIMIT)
        return 1;
    for (unsigned i = 0; i < 4 * count; i++)
        if (!isfinite(cmyk[i]) || cmyk[i] < 0 || cmyk[i] > 100) return 1;

    cmsHPROFILE source = cmsOpenProfileFromMem(profile, size);
    if (!source) return 2;
    cmsHPROFILE dest = NULL;
    cmsHTRANSFORM transform = NULL;
    int status = 2;
    if (cmsGetColorSpace(source) != cmsSigCmykData ||
        cmsGetDeviceClass(source) != cmsSigOutputClass ||
        cmsGetPCS(source) != cmsSigLabData ||
        !cmsIsTag(source, intent ? cmsSigAToB1Tag : cmsSigAToB0Tag) ||
        !cmsIsIntentSupported(source, intent, LCMS_USED_AS_INPUT)) goto done;

    dest = cmsCreate_sRGBProfile();
    if (!dest) goto done;
    transform = cmsCreateTransform(source, TYPE_CMYK_DBL, dest, TYPE_RGB_DBL,
                                   intent, cmsFLAGS_NOCACHE);
    if (!transform) goto done;
    cmsDoTransform(transform, cmyk, rgb, count);
    status = 0;
    for (unsigned i = 0; i < 3 * count; i++)
        if (!isfinite(rgb[i])) status = 3;

done:
    if (transform) cmsDeleteTransform(transform);
    if (dest) cmsCloseProfile(dest);
    cmsCloseProfile(source);
    return status;
}
