import React, { Component, ErrorInfo, ReactNode } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, SafeAreaView, StatusBar } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  resetKey: number;
  showDetails: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    resetKey: 0,
    showDetails: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error, showDetails: false };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
    // TODO: Enviar a Sentry o Crashlytics cuando este configurado.
  }

  private handleReset = () => {
    this.setState(prev => ({
      hasError: false,
      error: null,
      resetKey: prev.resetKey + 1,
      showDetails: false,
    }));
  };

  private toggleDetails = () => {
    this.setState(prev => ({ showDetails: !prev.showDetails }));
  };

  public render() {
    if (this.state.hasError) {
      return (
        <SafeAreaView style={styles.container}>
          <StatusBar barStyle="dark-content" backgroundColor="#FAFAFC" translucent={false} />
          <View style={styles.content}>
            <View style={styles.iconContainer}>
              <Icon name="alert-circle-outline" size={34} color="#1C1C1E" />
            </View>

            <Text style={styles.kicker}>Vista interrumpida</Text>
            <Text style={styles.title}>No pudimos abrir esta seccion</Text>
            <Text style={styles.message}>
              Guardamos tu sesion. Intenta cargar de nuevo; si vuelve a pasar, comparte el detalle con soporte para revisarlo.
            </Text>

            <TouchableOpacity style={styles.button} onPress={this.handleReset} activeOpacity={0.82}>
              <Icon name="refresh-outline" size={18} color="#FFFFFF" />
              <Text style={styles.buttonText}>Intentar de nuevo</Text>
            </TouchableOpacity>

            {this.state.error && (
              <TouchableOpacity style={styles.detailsButton} onPress={this.toggleDetails} activeOpacity={0.75}>
                <Text style={styles.detailsButtonText}>
                  {this.state.showDetails ? 'Ocultar detalle tecnico' : 'Ver detalle tecnico'}
                </Text>
                <Icon
                  name={this.state.showDetails ? 'chevron-up-outline' : 'chevron-down-outline'}
                  size={16}
                  color="#6E6E73"
                />
              </TouchableOpacity>
            )}

            {this.state.error && this.state.showDetails && (
              <View style={styles.errorBox}>
                <Text style={styles.errorLabel}>Detalle para soporte</Text>
                <Text style={styles.errorText}>{this.state.error.toString()}</Text>
              </View>
            )}
          </View>
        </SafeAreaView>
      );
    }

    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFC',
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingVertical: 32,
  },
  iconContainer: {
    width: 68,
    height: 68,
    borderRadius: 22,
    backgroundColor: '#F4F4F5',
    borderWidth: 1,
    borderColor: '#E5E5EA',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
  },
  kicker: {
    color: '#8E8E93',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  title: {
    color: '#1C1C1E',
    fontSize: 24,
    fontWeight: '900',
    marginBottom: 12,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  message: {
    color: '#636366',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
    maxWidth: 360,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1C1C1E',
    paddingVertical: 15,
    borderRadius: 14,
    width: '100%',
    maxWidth: 380,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  detailsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 14,
    marginTop: 6,
  },
  detailsButtonText: {
    color: '#6E6E73',
    fontSize: 13,
    fontWeight: '700',
  },
  errorBox: {
    backgroundColor: '#FFFFFF',
    padding: 14,
    borderRadius: 14,
    width: '100%',
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#E5E5EA',
    maxWidth: 380,
  },
  errorLabel: {
    color: '#8E8E93',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  errorText: {
    color: '#3C3C43',
    fontSize: 12,
    fontFamily: 'monospace',
    lineHeight: 17,
  },
});
