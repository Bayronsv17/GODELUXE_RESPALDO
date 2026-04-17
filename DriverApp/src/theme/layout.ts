import { Dimensions, StyleSheet } from 'react-native';

const { width, height } = Dimensions.get('window');

/**
 * Layout Tokens & Helpers
 * Based on GoDeluxe client application architecture.
 */
export const L = {
    window: {
        width,
        height,
    },
    sidebar: {
        width: 300,
    },
    spacing: {
        xs: 4,
        sm: 8,
        md: 16,
        lg: 24,
        xl: 32,
    },
    // Pattern: Layered positioning
    layer: {
        base: 1,
        content: 10,
        float: 50,
        overlay: 100,
        sidebar: 200,
    },
    // Common styles
    styles: {
        absoluteFill: StyleSheet.absoluteFillObject,
        centered: {
            alignItems: 'center' as const,
            justifyContent: 'center' as const,
        },
    }
};
