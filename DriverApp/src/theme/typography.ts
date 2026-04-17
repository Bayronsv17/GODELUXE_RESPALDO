/**
 * GODELUX Typography System
 * Mimics the client app's tight, bold headings and clean labels.
 */

import { Platform } from 'react-native';

export const T = {
    // Fonts are standard system fonts, but we use weights and letter-spacing to style them
    family: Platform.select({
        ios: 'System',
        android: 'normal', // React Native default which is Roboto or Inter depending on OS
    }),

    // Heading 1: For Logo/App Name (Matches logoText in client)
    h1: {
        fontSize: 32,
        fontWeight: '800' as const,
        letterSpacing: -1,
    },

    // Heading 2: Screen titles
    h2: {
        fontSize: 26,
        fontWeight: '700' as const,
        letterSpacing: -0.5,
    },

    // Heading 3: Mid-size titles
    h3: {
        fontSize: 20,
        fontWeight: '700' as const,
        letterSpacing: -0.3,
    },

    // Labels: For inputs or small emphasis
    label: {
        fontSize: 13,
        fontWeight: '600' as const,
    },

    // Body: Regular text
    body: {
        fontSize: 15,
        fontWeight: '400' as const,
    },

    // Small: Footers, muted info
    small: {
        fontSize: 13,
        fontWeight: '400' as const,
    },
};
