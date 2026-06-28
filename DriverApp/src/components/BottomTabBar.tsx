import React from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    Platform,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

export type Tab = 'home' | 'inbox' | 'account';

interface Props {
    activeTab: Tab;
    onTabChange: (tab: Tab) => void;
    inboxUnreadCount?: number;
}

export function BottomTabBar({ activeTab, onTabChange, inboxUnreadCount = 0 }: Props) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const bottomPad = Platform.OS === 'ios' ? Math.max(insets.bottom, 16) : Math.max(insets.bottom, 6);
    return (
        <View style={[styles.container, { paddingBottom: bottomPad }]}>
            {/* Home */}
            <TouchableOpacity
                style={styles.tab}
                onPress={() => onTabChange('home')}
                activeOpacity={0.7}
                accessibilityRole="tab"
                accessibilityLabel={t('tabs.home', 'Home')}
                accessibilityHint={t('tabs.homeHint', 'Go to the main map screen')}
                accessibilityState={{ selected: activeTab === 'home' }}
            >
                <Icon
                    name={activeTab === 'home' ? 'home' : 'home-outline'}
                    size={24}
                    color={activeTab === 'home' ? '#F5C518' : '#6B6B6B'}
                    accessible={false}
                />
                <Text style={[styles.tabLabel, activeTab === 'home' && styles.tabLabelActive]} accessible={false}>
                    {t('tabs.home', 'Home')}
                </Text>
            </TouchableOpacity>



            {/* Account / Profile */}
            <TouchableOpacity
                style={styles.tab}
                onPress={() => onTabChange('account')}
                activeOpacity={0.7}
                accessibilityRole="tab"
                accessibilityLabel={t('tabs.profile', 'Profile')}
                accessibilityHint={t('tabs.profileHint', 'Go to my profile and account screen')}
                accessibilityState={{ selected: activeTab === 'account' }}
            >
                <Icon
                    name={activeTab === 'account' ? 'account-circle' : 'account-circle-outline'}
                    size={24}
                    color={activeTab === 'account' ? '#F5C518' : '#6B6B6B'}
                    accessible={false}
                />
                <Text style={[styles.tabLabel, activeTab === 'account' && styles.tabLabelActive]} accessible={false}>
                    {t('tabs.profile', 'Profile')}
                </Text>
            </TouchableOpacity>

        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flexDirection: 'row',
        backgroundColor: '#111111',
        borderTopWidth: 1,
        borderTopColor: '#2A2A2A',
        paddingBottom: 6, // overridden inline via useSafeAreaInsets
        paddingTop: 8,
        paddingHorizontal: 8,
        shadowColor: '#000',
        shadowOpacity: 0.3,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: -3 },
        elevation: 12,
    },
    tab: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 4,
        gap: 3,
    },
    tabLabel: {
        fontSize: 10,
        fontWeight: '600',
        color: '#6B6B6B',
        marginTop: 2,
    },
    tabLabelActive: {
        color: '#F5C518',
    },
    badge: {
        position: 'absolute',
        top: -4,
        right: -6,
        backgroundColor: '#ef4444',
        borderRadius: 8,
        minWidth: 16,
        height: 16,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 3,
    },
    badgeText: {
        color: '#fff',
        fontSize: 9,
        fontWeight: '800',
    },
});

export default BottomTabBar;
