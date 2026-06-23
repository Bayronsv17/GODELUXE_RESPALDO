const React = require('react');
const { Text } = require('react-native');

function Icon(props) {
  return React.createElement(Text, props, props.name || 'icon');
}

Icon.loadFont = jest.fn();

module.exports = Icon;
