import React from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    Platform,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

export type Tab = 'home' | 'inbox' | 'account';

interface Props {
    activeTab: Tab;
    onTabChange: (tab: Tab) => void;
    onMenuPress: () => void;
    inboxUnreadCount?: number;
}

export function BottomTabBar({ activeTab, onTabChange, onMenuPress, inboxUnreadCount = 0 }: Props) {
    return (
        <View style={styles.container}>
            {/* Home */}
            <TouchableOpacity
                style={styles.tab}
                onPress={() => onTabChange('home')}
                activeOpacity={0.7}
            >
                <Icon
                    name={activeTab === 'home' ? 'home' : 'home-outline'}
                    size={24}
                    color={activeTab === 'home' ? '#F5C518' : '#6B6B6B'}
                />
                <Text style={[styles.tabLabel, activeTab === 'home' && styles.tabLabelActive]}>
                    Inicio
                </Text>
            </TouchableOpacity>

            {/* Inbox */}
            <TouchableOpacity
                style={styles.tab}
                onPress={() => onTabChange('inbox')}
                activeOpacity={0.7}
            >
                <View>
                    <Icon
                        name={activeTab === 'inbox' ? 'email' : 'email-outline'}
                        size={24}
                        color={activeTab === 'inbox' ? '#F5C518' : '#6B6B6B'}
                    />
                    {inboxUnreadCount > 0 && (
                        <View style={styles.badge}>
                            <Text style={styles.badgeText}>
                                {inboxUnreadCount > 9 ? '9+' : inboxUnreadCount}
                            </Text>
                        </View>
                    )}
                </View>
                <Text style={[styles.tabLabel, activeTab === 'inbox' && styles.tabLabelActive]}>
                    Inbox
                </Text>
            </TouchableOpacity>

            {/* Account / Profile */}
            <TouchableOpacity
                style={styles.tab}
                onPress={() => onTabChange('account')}
                activeOpacity={0.7}
            >
                <Icon
                    name={activeTab === 'account' ? 'account-circle' : 'account-circle-outline'}
                    size={24}
                    color={activeTab === 'account' ? '#F5C518' : '#6B6B6B'}
                />
                <Text style={[styles.tabLabel, activeTab === 'account' && styles.tabLabelActive]}>
                    Perfil
                </Text>
            </TouchableOpacity>

            {/* Menú hamburguesa */}
            <TouchableOpacity
                style={styles.tab}
                onPress={onMenuPress}
                activeOpacity={0.7}
            >
                <Icon name="menu" size={26} color="#6B6B6B" />
                <Text style={styles.tabLabel}>Menú</Text>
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
        paddingBottom: Platform.OS === 'ios' ? 16 : 6,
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
